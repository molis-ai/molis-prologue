# WO-ITEM-02-017 Canonical safe-integer decimal bytes（kernel 唯一 owner）

> 本页是 `canonicalSafeIntegerDecimalBytes` 的唯一开工入口。实现者只读本页与 CTR-ITEM-02-015。不得从 05-007 deadline、08/09/10 预像或 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-017` / `CTR-ITEM-02-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | kernel 唯一 `canonicalSafeIntegerDecimalBytes`：unknown → UTF-8 十进制 bytes 或 `undefined`。**不覆盖** FRAME、SHA、007 deadline、Host Clock |
| 已完成前置 | `WO-ITEM-02-001` `done/accepted`（kernel identity / SHA） |
| 直接后继 | `WO-ITEM-05-007-D` 消费本函数。不得把 02-011 / 05-007 整页标 ready |
| 迁移分类 | `全新实现` 已命名 kernel 编码；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007/008/009/010 已点名本函数但无 source | **closed**（本页收口唯一 owner） |
| `02` Host / Clock / 02-011 双进程 | **out of scope** |
| `03` 05-007 整页 prepare | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；identity 回归 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。02-011 / 05-007 整页仍 blocked。

**已完成。** 不得实现 FRAME / SHA / 007 deadline / Host。不得把 02-011 / 05-007 整页标 ready。非法输入返回 `undefined`，不 throw、不发明 `CANONICAL_INTEGER_INVALID`。

## 1. 功能与目标

给全 SDK 一条同步 kernel 编码：`canonicalSafeIntegerDecimalBytes(value)` → UTF-8 十进制 bytes 或 `undefined`。不读 Host，不读 Date，不算 digest。

合同钉死：

- 合法：`typeof number`、`Number.isInteger`、`Number.isSafeInteger`、禁止 `-0`、闭区间 `0..9007199254740991`
- 编码：无 BOM 的十进制 ASCII；除 `0` 本身外无前导零；无 `+`、无指数
- 非法（含 `-1`、`1.5`、`NaN`、`Infinity`、字符串、对象）返回 `undefined`，不 throw、不发明 `CANONICAL_INTEGER_INVALID`
- 函数名必须逐字 `canonicalSafeIntegerDecimalBytes`，供 007/008/009/010 预像按名调用

### 1.1 非目标

FRAME / SHA；007 deadline 预像；Clock sample；public export。

## 2. 必要背景与系统边界

005/007/008/009/010 写明「safe integer decimal 只复用 accepted kernel canonical bytes」。当前 kernel 只有 `canonicalExactRefBytes` 与 SHA，没有整数 decimal owner。本页是唯一 writer。ITEM-05 不得另写第二套。

ITEM-02 独占 `packages/sdk/src/kernel/**`（本刀只新增 `canonical-integer.ts`，不改 `canonical-json.ts` / `identity.ts`）与 `packages/sdk/test/item-02/**`。

## 3. 架构位置与调用链

```text
canonicalSafeIntegerDecimalBytes(value)
→ 整数闸
→ UTF-8 decimal bytes 或 undefined
```

无 I/O、无 Promise、无 `Date`。不 import Host / admin / application。

### 3.1 只读 accepted source

`Number.isInteger` / `Number.isSafeInteger`；007 deadline 已写 `0..Number.MAX_SAFE_INTEGER`。禁止占用 `FX-ITEM-02-001`～`016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-017.md
packages/sdk/src/kernel/canonical-integer.ts
packages/sdk/test/fixtures/item-02/canonical-integer.v1.json
packages/sdk/test/item-02/canonical-integer.test.ts
```

禁止改 02-011 / 05-007 整页页首；禁止改 `canonical-json.ts`。

## 5. Contract

### CTR-ITEM-02-015

**Surface：** `packages/sdk/src/kernel/canonical-integer.ts#canonicalSafeIntegerDecimalBytes`。无 public export。

**输入 / 输出：** unknown → `Uint8Array` 或 `undefined`。

**稳定错误：** 无 code；非法一律 `undefined`。

**Mock / 消费方：** focused `FX-ITEM-02-017`。后继 05-007-D / 008 / 009 / 010。Memory ≠ Host。

**版本：** `1`。改范围 / 前导零 / 符号，或把 02-011 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。`-0` 放 focused test。

## 7. 验收

`canonical-integer.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-017",contractVersion:1,cases:[...]}`。至少：`0`/`1`/`10`/`9007199254740991` 合法（expected 为 utf8 hex 字面量）、`-1` 非法。不得由 candidate 生成 expected。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/canonical-integer.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/identity.test.ts
git diff --check -- packages/sdk/src/kernel/canonical-integer.ts packages/sdk/test/fixtures/item-02/canonical-integer.v1.json packages/sdk/test/item-02/canonical-integer.test.ts
```

DoD：仅本切片；Host=0；02-011 / 05-007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Clock / Host，或把 02-011 / 05-007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 kernel + fixture + focused test。
3. 跑 §7。
4. 不得改 02-011 / 05-007 整页页首。
