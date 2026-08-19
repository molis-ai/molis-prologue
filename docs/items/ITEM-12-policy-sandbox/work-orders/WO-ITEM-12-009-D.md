# WO-ITEM-12-009-D permission-snapshot candidate persist/get

> 本页是 ACT-ITEM-12-009 的 **009-D** 唯一开工入口。实现者只读本页、CTR-ITEM-12-027、已验收 [`009-A`](./WO-ITEM-12-009-A.md) Port、[`009-C`](./WO-ITEM-12-009-C.md)。这是 10-002 前置链上的 **candidate content persist/get**半边：捕获 `PermissionSnapshotRelationPort`，`persist` 必须先调 009-C compile 再 `port.publish`，`get` 必须先 `port.get` 再 009-C read。**不** `issue({compositionRef})`、**不** attach / current / revalidate、**不** 关 `BLOCK-10-002-02`。**不得把 12-009 / 10-002 / 12-005 / 03-012 / 05-008 整页标 ready。** 不得占用 `FX-ITEM-12-001`～`022`，尤其 `003` / `017` / `018`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` 切片 `12-009-D` / `CTR-ITEM-12-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | application `bindPermissionSnapshotCandidateStoreV1`。**不覆盖** issue / current / 12-009 整页 |
| 已完成前置 | 009-A typed publish/get；009-C persist-intent + exact-ref read |
| 直接后继 | issue / attach 仍等 `BLOCK-12-009-01/02/04/06`。10-002 整页仍 blocked |
| 迁移分类 | `适配复用` 009-A Port + 009-C compile/read；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A Port + 009-C compile/read | **closed** |
| `02` issue / compositionRef / current attach / revalidate | **out of scope**（`BLOCK-12-009-01/02/04/06`、`BLOCK-10-002-02`） |
| `03` 12-005 per-touch / Host execute / 05-008 航海词 | **out of scope** |

本页关闭 12-009 的 **candidate row persist/get**半边。不把 12-009 / 10-002 / 12-005 / 03-012 / 05-008 标 ready。不关闭 `BLOCK-10-002-02`。ITEM-10 仍不得把 `publication` 当 identity fact。

009 leftover 否决 `issue` 信封与 inspect 微 WO。本刀不是 issue：不读 `compositionRef`，不写 context-current。本刀不是 inspect：不读 `contextRef`。只把已验收 persist-intent 交给已验收 Port。

## 1. 功能与目标

`bindPermissionSnapshotCandidateStoreV1(input)`：

1. 闭集键恰好 `schemaVersion, port`。`schemaVersion` 恰好 `1`。
2. `port` 必须有可枚举 data-descriptor 函数 `publish` 与 `get`。用 `Function.prototype.bind` 捕获一次。
3. extra-key / `list` / `title` / `Date` / `current` / `issue` / `attach` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ persist, get }`。

`persist(raw)`：

- `raw` 闭集恰好 `schemaVersion, value`（与 009-C compile 相同）。
- 必须调用 `compilePermissionSnapshotPersistIntentV1(raw)`。失败原样返回 `SNAPSHOT_INVALID`，**零次** `publish`。
- 成功必须调用 `captured.publish({ snapshotCommit, ruleSetBindings })`，两字段取自 009-C intent，不得改 hash / expectedRevision / codec 字面。
- 成功输出冻结 `{ status:"ok", value: { publication, storeReceipt } }`。`publication` 必须与 009-C intent.publication 逐字段相等。`storeReceipt` 原样来自 Port。
- Port throw / 非对象收据 → `SNAPSHOT_INVALID`。

`get(raw)`：

- `raw` 闭集恰好 `schemaVersion, ref, codec`。
- 必须调用 `captured.get({ snapshotRef: ref, codec })`。
- 再调用 `readPermissionSnapshotExactRefV1({ schemaVersion:1, ref, snapshot: record.snapshot })`。失败原样 `SNAPSHOT_INVALID`。
- 成功输出冻结 `{ status:"ok", value }`，`value` 是 009-C `PermissionSnapshotV1`。

bind 后改原 `port.publish` / `port.get` 不得影响已捕获实现。

禁止 HMAC / `Date.now` / list Port / 发明 `queryDigest` / 改 009-A / 009-B / 009-C 产品 / 发明 `compositionRef` kind / 发明 Host semantic digest。

### 1.1 非目标

`issue({compositionRef})`、attach/replace/current、revalidate / `VerifiedPermissionSnapshotV1`、关 `BLOCK-10-002-02`、12-005-E、Host execute、05-008 新航海词、标 12-009 / 10-002 ready。

## 2. 必要背景

009-C 只编译 persist-intent，明确不写 store。009-A 已交付 typed `publish`/`get`。12-009 leftover 把 `issue` 留在外国 `compositionRef` owner。M2/M3 的 10-002 链仍缺一条可观察的 candidate **row**：同一 value persist 后再 get，必须等于单独 009-C read。本刀只组合，不重写 CAS / digest / relation 事务。

测试 Port 用进程内捕获对象模拟 009-A 形，**不得**调 Tauri / SQLite / live Host。占位 `kind:"composition"` 与 009-C 相同，不是 01 accepted locator。

## 3. 架构位置

```text
future issue（仍 blocked）
→ bindPermissionSnapshotCandidateStoreV1
→ compilePermissionSnapshotPersistIntentV1
→ PermissionSnapshotRelationPort.publish / get
→ readPermissionSnapshotExactRefV1
```

必须放在 `packages/sdk/src/policy/application/permission-snapshot-candidate.ts`。禁止 public export。禁止 Domain import Port。禁止改 009-A / 009-C 产品。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/policy/application/permission-snapshot-candidate.ts
packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-candidate.v1.json
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-C.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-D.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
```

禁止改 009-A / 009-B 产品、005 / 007-B、roadmap、`FX-001`～`022`。禁止 leftover junk。

### 4.2 API

```ts
export function bindPermissionSnapshotCandidateStoreV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法 `SNAPSHOT_INVALID`（归 009-C / Port 失败）。

## 5. Contract

### CTR-ITEM-12-027

**Surface：** application `bindPermissionSnapshotCandidateStoreV1`。无 public export。

**输入 / 输出：** `{schemaVersion, port}` → `{ persist, get }`。persist `{schemaVersion,value}` → `{publication, storeReceipt}`。get `{schemaVersion,ref,codec}` → `PermissionSnapshotV1`。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`；方法 `SNAPSHOT_INVALID`。

**Mock / 消费方：** `FX-ITEM-12-023`。不得当 current / verified / 10-002 整页已通。

**版本：** `1`。加 issue/attach / 标 12-009 / 10-002 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 009-A 事务。不扫描 latest。不发明 current。

## 7. 验收

fixture `FX-ITEM-12-023`。至少：

- `bind-ok`：persist 后再 get，`publication` 与单独 009-C compile 相等；get value 与单独 009-C read 相等
- `compile-fail`：非法 value → `SNAPSHOT_INVALID` 且 `publish` 调用次数=0
- `get-miss`：未知 ref → `SNAPSHOT_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `port.publish`，仍走捕获实现

测试 Port 只做内存 publish/get 形。源码必须含 `compilePermissionSnapshotPersistIntentV1`、`readPermissionSnapshotExactRefV1`、`publish`、`get`。不得含 `issue(` / `attach` / `revalidate` / `proposePendingTransitionV1`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts packages/sdk/test/item-12/p0/permission-snapshot-content.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/policy/application/permission-snapshot-candidate.ts packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts
node scripts/check-architecture.mjs --verify-only
```

**实现事实：** focused 9/9；009-C 回归 7/7；isolated tsc 0；`ARCHITECTURE_VALID`。12-009 / 10-002 / 12-005 / 03-012 / 05-008 整页仍 `incomplete/blocked`。`BLOCK-10-002-02` 仍开。

### Definition of Done

- [x] persist/get 调用 009-C + 009-A 形 Port；bind-ok 与单独 009-C 相等
- [x] 12-009 / 10-002 / 12-005 / 03-012 / 05-008 整页仍 blocked；`BLOCK-10-002-02` 仍开

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；009-C 回归 7/7；合计 16/16；allowlist tsc 0；`ARCHITECTURE_VALID`。只组合 009-C + Port 形，不 issue / attach。12-009 / 10-002 / 12-005 / 03-012 / 05-008 整页仍 `incomplete/blocked`。`BLOCK-10-002-02` 仍开。

## 8. 失败与恢复

需要 issue、attach、关 `BLOCK-10-002-02`、改 009-A/C、标 12-009 / 10-002 / 12-005 ready 时停止。

## 9. 开工顺序

1. 本页已 `ready / done`。12-009 / 10-002 / 12-005 / 03-012 / 05-008 仍 blocked。
2. application factory + `FX-ITEM-12-023` + focused 已写。
3. 跑 §7。不得改 roadmap。不得 commit。
