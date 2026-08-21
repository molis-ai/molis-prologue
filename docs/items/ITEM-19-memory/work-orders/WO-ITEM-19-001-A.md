# WO-ITEM-19-001-A Memory tags domain（64 × 128，无 journal / fingerprint）

> 本页是 ACT-ITEM-19-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-19-012、以及合同 L560 的 tags 界。不得从 001 整页 scope/CAS、inline 16 KiB、candidate consent 或 Artifact relation 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-A` / `CTR-ITEM-19-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateMemoryTagsV1`：闭集 `{ tags }`。**不覆盖** content 16 KiB、scope、query limit、fingerprint |
| 已完成前置 | 无产品代码前置。只读合同 tags 字面界 |
| 直接后继 | leftover snapshot tags 已由 [`WO-ITEM-19-001-TAGS`](./WO-ITEM-19-001-TAGS.md) `done/accepted` 领取。001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 / 20-001 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` tags 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 tags `各≤128 bytes / 最多 64` | **closed** |
| `02` 001 整页 scope / CAS / fingerprint | **out of scope** |
| `03` inline content 16 KiB / SafeInlineText | **out of scope**（`SafeInlineText` 形状未在本 Item 闭） |
| `04` 10-002 / 08-004 / 19-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 content 16 KiB / scope / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。超 64 项或单项超 128 一律 `MEMORY_INVALID_INPUT`。

## 1. 功能与目标

给 Memory 一条同步 Domain 校验：closed `{ tags }` → 冻结 `tags` 或稳定错误。不读 content，不算 digest，不读 Date。

合同已写死：`tags 各≤128 bytes/最多64`。

- `tags` 必须是 dense Array，长度 `0..64`
- 每项是 string，UTF-8 `0..128`，无 NUL
- extra-key / 缺字段 / 非数组 / 非 string / NUL / 超 64 项 / 单项超 128 → `MEMORY_INVALID_INPUT`
- 本刀不发 `MEMORY_CONTENT_TOO_LARGE`（那是 inline 正文 16 KiB）

成功 `{ status:"ok", value:{ tags } }`，递归 freeze。

### 1.1 非目标

`content` / SafeInlineText / ResultResourceRef；`limit 1..200`；scope / OwnerScope；candidate consent；purge 状态机；canonical fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-19-003 已命名 `MEMORY_INVALID_INPUT`。L560 写死 tags 计数与字节界。UTF-8 计数沿用已验收 Domain `TextEncoder`。NUL 拒绝是既有 Domain 字符串律，不是新算法。

## 3. 架构位置与调用链

```text
validateMemoryTagsV1({ tags })
→ decode 闭集
→ 64 × 128
→ frozen { tags } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

合同 L560 tags 界；CTR-ITEM-19-003 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_TAGS_INVALID`。禁止占用 `FX-ITEM-19-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-A.md
packages/sdk/src/memory/domain/tags.ts
packages/sdk/test/fixtures/item-19/tags.v1.json
packages/sdk/test/item-19/p0/tags.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`tags`。

禁止键：`content` / `fingerprint` / `cursor` / `owner` / `callback` / `execute` / `grant`。

## 5. Contract

### CTR-ITEM-19-012

**Surface：** `packages/sdk/src/memory/domain/tags.ts#validateMemoryTagsV1`。无 public export。

**输入 / 输出：** closed `{ tags }` → frozen `{ tags }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_CONTENT_TOO_LARGE` / `MEMORY_CURSOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-19-009`。后继 001 create/update。Memory ≠ Host。

**版本：** `1`。把 content 16 KiB / scope / fingerprint / 001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、query。无 `Date`。

## 7. 验收

`tags.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-009",contractVersion:1,cases:[...]}`。至少：空 tags 合法、64 项合法、65 项非法、单项 128 合法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/tags.test.ts
git diff --check -- packages/sdk/src/memory/domain/tags.ts packages/sdk/test/fixtures/item-19/tags.v1.json packages/sdk/test/item-19/p0/tags.test.ts
```

DoD：仅本切片；content/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 content 16 KiB / SafeInlineText / fingerprint / scope，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
