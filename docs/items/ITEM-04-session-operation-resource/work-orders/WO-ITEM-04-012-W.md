# WO-ITEM-04-012-W Session directory source Port get-one 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-W** 唯一开工入口。实现者只读本页、CTR-ITEM-04-089、已验收 [`012-L`](./WO-ITEM-04-012-L.md)、[`012-O`](./WO-ITEM-04-012-O.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.1 / §5.2。这是 directory 的 **Source Port get-one 绑定**半边：闭集 factory 捕获 `get`，请求只含 `sessionRef`，planted 观察做闭集校验。**不** `list`、**不** HMAC、**不**发明 queryDigest、**不** Application、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`098`。字母是 **`W`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-W` / `CTR-ITEM-04-089` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Port `bindSessionDirectorySourcePortV1` + get 请求/观察编译。**不覆盖** list / HMAC / queryDigest / Application / 012-A 整页 |
| 已完成前置 | 012-L / 012-O ref 文法；012-A §5.2 get 字面；§4.1 factory 闭集 |
| 直接后继 | getDirectoryEntry Application；list Port。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §5.2 get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §5.2 get + §4.1 factory | **closed** |
| `02` list / HMAC / queryDigest / StablePage | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-01` / `A-29` 的 **get-one factory 绑定**半边。list / native window 仍开。不把 012-A 标 ready。

## 1. 功能与目标

### 1.1 `compileSessionDirectorySourceGetRequestV1(input)`

1. 闭集键恰好 `sessionRef`（§5.2 get 输入无 owner、无 schemaVersion）。
2. `sessionRef` 规则与 012-L / 012-O 相同：`kind="session"`，id 文法，revision `1..2147483647`，拒绝 `-0`。
3. extra-key / `title` / `cursor` / `token` / `list` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出冻结 `{ sessionRef }`。

### 1.2 `compileSessionDirectorySourceObservationV1(input)`

这是 §5.2 observation 的 **get-one 投影**，不是 ACT-001 `SessionCoreRecord` 复制。Port 已绑定 Runtime owner，本刀 **不**回 `owner` 对象、**不**回 `keyScopeRef`。digest 只验 `sha256:`+64 小写 hex 形，**不**计算 preimage。

闭集键恰好：

`session, sessionValueDigest, lastActivityAtMs, operationCounts, operationAggregateDigest, sourceGenerationDigest`

`session` 闭集恰好：`schemaVersion, ownerNamespaceDigest, ref, state, persistence, createdAtMs, updatedAtMs`。`schemaVersion` 恰好 `1`。`ref` 同 012-L。`state` 过 `classifySessionStateV1({state})`（含 `purged`）。`persistence` 过 `classifySessionPersistenceV1({persistence})`。时间戳与 `lastActivityAtMs` 为整数 `0..9007199254740991`，拒绝 `-0`。三个 digest 必须是 `sha256:`+64 小写 hex。`operationCounts` 闭集 `{active,terminal,reconciliationRequired}`，三项同整数规则。

extra-key / `owner` / `keyScopeRef` / `title` / `list` / `Date` → `SESSION_INVALID`。

### 1.3 `bindSessionDirectorySourcePortV1(input)`

1. 闭集键恰好 `schemaVersion, get`。`schemaVersion` 恰好 `1`。`get` 必须是可枚举 data-descriptor 函数。用 `Function.prototype.bind` **捕获一次**。
2. extra-key / `list` / `cursor` / `token` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
3. 合法输出冻结 Port：`{ get }`。`get(raw)`：
   - 先 `compileSessionDirectorySourceGetRequestV1(raw)`；失败原码
   - `await capturedGet(冻结 { sessionRef })`
   - `null` / `undefined` → `{ status:"ok", value:null }`
   - 否则 `compileSessionDirectorySourceObservationV1`；失败 → `STORAGE_CORRUPT`
4. bind 之后改原对象的 `get` 不得影响已捕获方法。

禁止 HMAC / `Date.now` / `createHash` / 发明 queryDigest / 实现 `list`。

### 1.4 非目标

list、StablePage、HMAC、queryDigest 公式、Application、Host execute、标 012-A ready。

## 2. 必要背景

012-A §5.2：factory 已绑定 owner；get 输入只有 `sessionRef`。invalid source row = `STORAGE_CORRUPT`。Memory planted 不声称 process durability。JS 不得实现 HMAC。

## 3. 架构位置

```text
future getDirectoryEntry
→ bound SessionDirectorySourcePort.get
→ compile request + planted get + compile observation
→ observation | null | STORAGE_CORRUPT
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/ports/session-directory-source.ts
packages/sdk/test/item-04/session-directory-source.test.ts
packages/sdk/test/fixtures/item-04/session-directory-source.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-W.md
```

禁止改 012-C～V 产品、roadmap。禁止占用 `FX-009` / `080`～`098`。禁止新建 `012-K`。禁止 `list` 实现。

### 4.2 API

```ts
export function compileSessionDirectorySourceGetRequestV1(input: unknown): Result;
export function compileSessionDirectorySourceObservationV1(input: unknown): Result;
export function bindSessionDirectorySourcePortV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。

## 5. Contract

### CTR-ITEM-04-089

**Surface：** Port `bindSessionDirectorySourcePortV1`。无 public export。无 `list`。

**输入 / 输出：** factory `{schemaVersion,get}` → 冻结 Port。get → observation | null。

**稳定错误：** `SESSION_INVALID` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。

**Mock / 消费方：** `FX-ITEM-04-099`。后继 Application get。不得当 list / HMAC 已通。

**版本：** `1`。加 list / 发明 queryDigest / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。null 不是错误。不 throw Host error。

## 7. 验收

fixture `FX-ITEM-04-099`。至少：

- `get-hit`：planted 观察 → ok observation
- `get-miss`：未知 ref → ok `null`
- `bad-observation`：观察 extra-key / 坏 digest → `STORAGE_CORRUPT`
- `bad-request`：get 输入 extra-key → `SESSION_INVALID`
- `bad-factory`：factory 带 `list` 或 extra-key → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `get`，仍走捕获实现

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-source.test.ts packages/sdk/test/item-04/session-directory-entry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/ports/session-directory-source.ts packages/sdk/test/item-04/session-directory-source.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] bind 捕获 `get`；hit / miss / STORAGE_CORRUPT / RUNTIME_OPTIONS_INVALID 成立
- [x] 无 `list` / HMAC / queryDigest 公式
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-L 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。planted get-hit / miss / STORAGE_CORRUPT / bind-capture 成立。无 list / HMAC / queryDigest。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、queryDigest、Application、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Port + fixture + 测试。
3. 跑 §7。不得改 roadmap。
