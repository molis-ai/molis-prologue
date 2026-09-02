# WO-ITEM-32-001-C ContextSource folder maxFiles domain（1..10000，无 glob / I/O）

> 本页是 ACT-ITEM-32-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-32-011、以及 CTR-ITEM-32-002 的 `maxFiles 1..10000`。不得从 001 整页 glob、maxDepth、Host walk 或 001-A/B 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-32` / `ACT-ITEM-32-001` 切片 `32-001-C` / `CTR-ITEM-32-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M7` |
| 覆盖 | 纯 Domain `validateContextSourceMaxFilesV1`：闭集 `{ maxFiles }`。**不覆盖** glob、maxDepth、maxFileBytes、Host walk |
| 已完成前置 | `WO-ITEM-32-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 32-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` maxFiles 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `maxFiles 1..10000` | **closed**（本页收窄到 `SOURCE_INPUT_DENIED`） |
| `02` glob / maxDepth / maxFileBytes | **out of scope** |
| `03` Host walk / fingerprint | **out of scope** |
| `04` 32-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 glob / walk / maxDepth。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。decode / 越界 / `-0` / `0` 一律 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_FILES_INVALID`，不发 `SOURCE_TOO_LARGE`。字面 `10000`，不用下划线。

## 1. 功能与目标

给 local-folder 一条同步 Domain 校验：closed `{ maxFiles }` → 冻结整数或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`maxFiles 1..10000`。字面不用下划线。

- `maxFiles` 必须是整数、finite、非 `-0`
- 合法区间 `1..10000`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `glob` / `maxDepth` / `maxFileBytes` / `maxTotalBytes` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `root` → `SOURCE_INPUT_DENIED`

本切片不发 `SOURCE_TOO_LARGE`。不发明 `SOURCE_FILES_INVALID`。

成功 `{ status:"ok", value:{ maxFiles } }`，递归 freeze。

### 1.1 非目标

glob / MIME；001-B maxDepth；maxFileBytes / maxTotalBytes；Host walk；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-32-002 已写死 `maxFiles 1..10000`。walk / glob 仍归 001 整页。本刀只校验单整数。

## 3. 架构位置与调用链

```text
validateContextSourceMaxFilesV1({ maxFiles })
→ decode 闭集
→ 1..10000
→ frozen { maxFiles } 或 SOURCE_INPUT_DENIED
```

无 I/O、无 Promise、无 `Date`。不 import provider-kind / max-depth。

### 3.1 只读 accepted source

CTR-ITEM-32-002 / 008。禁止发明 `SOURCE_FILES_INVALID`。禁止占用 `FX-ITEM-32-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-32-context-source/contract.md
docs/items/ITEM-32-context-source/behavior.md
docs/items/ITEM-32-context-source/README.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-C.md
packages/sdk/src/context-source/domain/max-files.ts
packages/sdk/test/item-32/fixtures/max-files.v1.json
packages/sdk/test/item-32/p0/max-files.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A / 001-B 产品文件。

root 闭集：`maxFiles`。

## 5. Contract

### CTR-ITEM-32-011

**Surface：** `packages/sdk/src/context-source/domain/max-files.ts#validateContextSourceMaxFilesV1`。无 public export。

**输入 / 输出：** closed `{ maxFiles }` → frozen `{ maxFiles }` 或 `{ status:"error", code }`。

**稳定错误：** `SOURCE_INPUT_DENIED`。本切片不发 `SOURCE_TOO_LARGE`。

**Mock / 消费方：** focused `FX-ITEM-32-013`。后继 001 folder intake。Memory ≠ Host。

**版本：** `1`。把 glob / walk / 001 整页放进本切片，或把 32-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。`-0` 因 JSON 无法表达，放 focused test。

## 7. 验收

`max-files.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-32-013",contractVersion:1,cases:[...]}`。至少：`maxFiles=1` 合法、`maxFiles=10000` 合法、`maxFiles=10001` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/max-files.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/max-depth.test.ts
git diff --check -- packages/sdk/src/context-source/domain/max-files.ts packages/sdk/test/item-32/fixtures/max-files.v1.json packages/sdk/test/item-32/p0/max-files.test.ts
```

DoD：仅本切片；glob/walk=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 glob / Host walk / fingerprint，或把 32-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
