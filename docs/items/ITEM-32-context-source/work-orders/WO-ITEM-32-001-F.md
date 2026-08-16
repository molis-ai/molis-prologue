# WO-ITEM-32-001-F ContextSource index-manifest state domain（staging|ready|quarantined，无 9 态）

> 本页是 ACT-ITEM-32-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-32-014、以及 CTR-ITEM-32-004 的 `state: "staging" | "ready" | "quarantined"`。不得从 001 整页 revision 9 态、publish/CAS 或 001-A～E 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-32` / `ACT-ITEM-32-001` 切片 `32-001-F` / `CTR-ITEM-32-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M7` |
| 覆盖 | 纯 Domain `classifyContextSourceIndexManifestStateV1`：闭集 `{ state }`。**不覆盖** revision 9 态、publish、CAS、chunk |
| 已完成前置 | `WO-ITEM-32-001-A`～`001-E` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 32-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` index-manifest state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `staging\|ready\|quarantined` | **closed**（本页收窄到 `SOURCE_INPUT_DENIED`） |
| `02` revision 9 态 / publish / CAS / chunk | **out of scope** |
| `03` 001-A～E / fingerprint | **out of scope** |
| `04` 32-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-E 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 revision 9 态 / publish / CAS。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_MANIFEST_STATE_INVALID`，不发 `SOURCE_MANIFEST_CORRUPT` / `SOURCE_INDEX_INCOMPLETE`。

## 1. 功能与目标

给 index-manifest 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`staging|ready|quarantined`。

- `state` 必须是这三字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `revision` / `fingerprint` / `callback` / `execute` / `grant` / `chunks` / `digest` / `parser` / `cursor` → `SOURCE_INPUT_DENIED`

本切片不发 `SOURCE_MANIFEST_CORRUPT` / `SOURCE_INDEX_INCOMPLETE`。不发明 `SOURCE_MANIFEST_STATE_INVALID`。不做 `ContextSourceRevisionState` 九字面。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

revision 9 态转移；publish / CAS；chunk quarantine 算法；001-A～E；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-32-004 已写死 manifest `state` 三字面。`SOURCE_MANIFEST_CORRUPT` / `SOURCE_INDEX_INCOMPLETE` 属于 runtime 完整性，本刀不得占用。本刀只分类单字面。

## 3. 架构位置与调用链

```text
classifyContextSourceIndexManifestStateV1({ state })
→ decode 闭集
→ staging|ready|quarantined
→ frozen { state } 或 SOURCE_INPUT_DENIED
```

无 I/O、无 Promise、无 `Date`。不 import provider-kind / search-limit / ITEM-04。

### 3.1 只读 accepted source

CTR-ITEM-32-004 / 008。禁止发明 `SOURCE_MANIFEST_STATE_INVALID`。禁止占用 `FX-ITEM-32-001`～`015`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-32-context-source/contract.md
docs/items/ITEM-32-context-source/behavior.md
docs/items/ITEM-32-context-source/README.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-F.md
packages/sdk/src/context-source/domain/index-manifest-state.ts
packages/sdk/test/item-32/fixtures/index-manifest-state.v1.json
packages/sdk/test/item-32/p0/index-manifest-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～E 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-32-014

**Surface：** `packages/sdk/src/context-source/domain/index-manifest-state.ts#classifyContextSourceIndexManifestStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `SOURCE_INPUT_DENIED`。本切片不发 `SOURCE_MANIFEST_CORRUPT` / `SOURCE_INDEX_INCOMPLETE`。

**Mock / 消费方：** focused `FX-ITEM-32-016`。后继 001 index publish。Memory ≠ Host。

**版本：** `1`。把 revision 9 态 / publish / 001 整页放进本切片，或把 32-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。不做状态转移。

## 7. 验收

`index-manifest-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-32-016",contractVersion:1,cases:[...]}`。至少：`staging` 合法、`ready` 合法、`quarantined` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/index-manifest-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/search-limit.test.ts
git diff --check -- packages/sdk/src/context-source/domain/index-manifest-state.ts packages/sdk/test/item-32/fixtures/index-manifest-state.v1.json packages/sdk/test/item-32/p0/index-manifest-state.test.ts
```

DoD：仅本切片；9 态/publish=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 revision 转移表 / publish / CAS，或把 32-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
