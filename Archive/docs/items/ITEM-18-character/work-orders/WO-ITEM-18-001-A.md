# WO-ITEM-18-001-A Character list limit domain（1..200，无 cursor / fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-18-014、以及合同 `list/catalog limit 1..200`。不得从 001 整页 draft/binding、catalog digest 或 executor resolution 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-A` / `CTR-ITEM-18-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateCharacterListLimitV1`：闭集 `{ limit }`。**不覆盖** cursor、bindings、draft、fingerprint |
| 已完成前置 | 无产品代码前置。只读合同 list/catalog `limit 1..200` |
| 直接后继 | 001 整页仍 blocked。不得把 18-001 / 10-002 / 08-004 / 19-001 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` limit 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 list/catalog `limit 1..200` | **closed** |
| `02` 001 整页 draft / binding / fingerprint | **out of scope** |
| `03` safe metadata 1024 / binding 128 | **out of scope**（键未闭成独立对象） |
| `04` 10-002 / 08-004 / 18-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 draft / binding / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`limit=0` / `201` / `-0` 一律 `CHARACTER_INPUT_INVALID`。

## 1. 功能与目标

给 Character list/catalog 一条同步 Domain 校验：closed `{ limit }` → 冻结 `limit` 或稳定错误。不读 cursor，不算 digest，不读 Date。

合同已写死：`list/catalog limit 1..200`。`CharacterCatalogQuery` / `CharacterRepositoryQuery` 都有 `limit: number`。

- `limit` 必须是整数、finite、非 `-0`
- 合法区间 `1..200`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `cursor` / `fingerprint` / `owner` / `callback` / `execute` / `grant` / `draft` / `bindings` → `CHARACTER_INPUT_INVALID`

成功 `{ status:"ok", value:{ limit } }`，递归 freeze。

### 1.1 非目标

cursor；CharacterDraft / name / description；binding 数组；catalog digest；executor resolution；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-18-007 已命名 `CHARACTER_INPUT_INVALID`。整数规则沿用已验收 Domain。本刀不区分 list vs catalog：同一 `limit` 键、同一 `1..200`。

## 3. 架构位置与调用链

```text
validateCharacterListLimitV1({ limit })
→ decode 闭集
→ 1..200
→ frozen { limit } 或 CHARACTER_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

合同 L281 `list/catalog limit 1..200`；CTR-ITEM-18-007。禁止发明 `CHARACTER_LIMIT_INVALID`。禁止占用 `FX-ITEM-18-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-A.md
packages/sdk/src/character/domain/list-limit.ts
packages/sdk/test/fixtures/item-18/list-limit.v1.json
packages/sdk/test/item-18/p0/list-limit.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`limit`。

## 5. Contract

### CTR-ITEM-18-014

**Surface：** `packages/sdk/src/character/domain/list-limit.ts#validateCharacterListLimitV1`。无 public export。

**输入 / 输出：** closed `{ limit }` → frozen `{ limit }` 或 `{ status:"error", code }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_NOT_FOUND` / `CHARACTER_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-18-009`。后继 001 list/catalog。Memory ≠ Host。

**版本：** `1`。把 draft/binding/fingerprint/001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、cursor。无 `Date`。

## 7. 验收

`list-limit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-009",contractVersion:1,cases:[...]}`。至少：`limit=1` 合法、`limit=200` 合法、`limit=201` 非法、extra-key。`-0` 因 JSON 无法表达，放 focused test。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/list-limit.test.ts
git diff --check -- packages/sdk/src/character/domain/list-limit.ts packages/sdk/test/fixtures/item-18/list-limit.v1.json packages/sdk/test/item-18/p0/list-limit.test.ts
```

DoD：仅本切片；draft/binding=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 draft / binding / fingerprint / cursor codec，或把 18-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
