# WO-ITEM-19-001-J Memory scope domain（四变体 + ExactRef，无 owner 求交 / CAS）

> 本页是 ACT-ITEM-19-001 的 **001-J** 唯一开工入口。实现者只读本页、CTR-ITEM-19-021、以及合同已写死的 `MemoryScope`。不得从 001 整页 CAS、content、fingerprint 或 001-A～I 补猜 execute。不得把 19-001 / 10-002 / 08-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-J` / `CTR-ITEM-19-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateMemoryScopeV1`：`MemoryScope` 四变体 + 嵌套 ExactRef。**不覆盖** owner 求交、CAS、content、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-I` `done/accepted`。本刀不调用它们 |
| 直接后继 | 合同纠偏已写入 CTR-ITEM-19-022。[`WO-ITEM-19-001-INPUT`](./WO-ITEM-19-001-INPUT.md) 已 `done`。[`WO-ITEM-19-001-OWNER`](./WO-ITEM-19-001-OWNER.md) 已冻 `ready/ready`。下一步不是 001-K。001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` scope 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `MemoryScope` 四变体已写死 | **closed** |
| `02` Runtime owner 求交 / `MEMORY_SCOPE_DENIED` | **out of scope** |
| `03` CAS / content / fingerprint / cursor | **out of scope** |
| `04` 10-002 / 08-004 / 19-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 13/13；001-I 回归 7/7；`git diff --check` 0；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 owner 求交 / CAS / content / fingerprint。不得把 001 整页或 10-002 / 08-004 标 ready。未知 kind、变体 × ref 错配、revision `0` / `-0`、extra-key 只发 `MEMORY_INVALID_INPUT`。

## 1. 功能与目标

给 Memory 一条同步 Domain 校验：closed tagged union → 冻结同一形状或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

```ts
{ kind: "owner" }
{ kind: "app" }
{ kind: "character"; characterRef: ExactRef<"character"> }
{ kind: "session"; sessionRef: ExactRef<"session"> }
```

- `owner` / `app` 只能有 `{ kind }`
- `character` 必须带合法 `ExactRef<"character">`
- `session` 必须带合法 `ExactRef<"session">`
- ExactRef 只读复用已落地结构：仅 `kind` / `id` / `revision`；`id` UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647`，禁 `-0`
- 不调用 `kernel/admin/exact-ref.ts#validateExactRef`（它抛 `ADMIN_INPUT_INVALID`）
- 不发明 `MEMORY_SCOPE_INVALID`。未知 `kind`、缺/错 ref、变体 × ref 错配、revision `0`、extra-key、禁止键一律 `MEMORY_INVALID_INPUT`
- `{ kind: "owner" }` 合法只表示形状对；跨 owner 仍归后继 `MEMORY_SCOPE_DENIED`

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `latest` / `content` / `cursor`

成功 `{ status:"ok", value:<冻结的同一形状> }`。

### 1.1 非目标

owner 求交；CAS；content 16 KiB；fingerprint；cursor；purge；relation state；export Host；public facade；把 001-H+001-I 再包一层。

## 2. 必要背景与系统边界

ITEM-19 独占 `packages/sdk/src/memory/**` 与 `packages/sdk/test/item-19/**`。根对象就是 `MemoryScope`，不是再包一层 `{ scope }`。禁止 import `scenario-pack/domain/memory-scope.ts`。

## 3. 架构位置与调用链

```text
validateMemoryScopeV1(input)
→ decode 闭集 tagged union
→ 校验变体 × ExactRef
→ frozen MemoryScope 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。`memory/domain` 只许同域 domain 或 kernel。推荐零值 import；类型可用 `import type` 指 `ExactRef`。

### 3.1 只读 accepted source

`MemoryScope`；CTR-ITEM-19-003。禁止占用 `FX-ITEM-19-001`～`017`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-J.md
packages/sdk/src/memory/domain/scope.ts
packages/sdk/test/fixtures/item-19/scope.v1.json
packages/sdk/test/item-19/p0/scope.test.ts
```

禁止改 001 整页页首为 ready；禁止改 001-A～I 产品文件；禁止改 08/10/12/13/23 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-19-021

**Surface：** `packages/sdk/src/memory/domain/scope.ts#validateMemoryScopeV1`。无 public export。

**输入 / 输出：** closed `MemoryScope` → frozen `MemoryScope` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SCOPE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-19-018`。后继 001 CAS / persist。Memory ≠ Host。

**版本：** `1`。把 owner 求交 / CAS / content / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`scope.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-018",contractVersion:1,cases:[...]}`。至少：`owner` 合法、`app` 合法、`character` + 合法 character ExactRef、`session` + 合法 session ExactRef、`character` 缺 `characterRef`、`owner` 多 `characterRef`、`character` 却给 session ref、revision `0`、extra-key / 禁止键 `ownerFingerprint`、未知 `kind`。focused 再补 `-0` revision。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/scope.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/export-include-content.test.ts
git diff --check -- packages/sdk/src/memory/domain/scope.ts packages/sdk/test/fixtures/item-19/scope.v1.json packages/sdk/test/item-19/p0/scope.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：仅本切片；owner 求交 / CAS / content / fingerprint / Host = 0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 owner 求交 / CAS / content / fingerprint，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
