# WO-ITEM-27-009-D 可选装配 Memory commit

> 唯一开工入口。公共事实以 Contract §0.9.1.6 / CTR-ITEM-27-011 与 Behavior §1.10.3 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-009` 第四刀（optional memory commit） |
| Design anchor / revision | `app-data-application-module-commit-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.9.1.6；CTR-011；BEH-001 + §1.10.3 |
| 前置 | 009-A / 009-B / 009-C / 008-A `done/accepted` |
| 迁移分类 | `借鉴` 009-C 可选键 + 008-A Memory port；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 6/6；009-A/B/C 回归 12/12；主 Session scoped self-review Blocker/P1=`0/0`。无 public / Host。

**已完成。** 不得改 FX-024/030。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 009-A / 009-B / 009-C / 008-A | **closed** |
| `02` public / composition / 008 Host | **out of scope** |
| `03` 改 FX-024 / 缺省六键 | **out of scope** |
| `04` Contract §0.9.1.6 | **closed**（本轮写入） |

## 1. 功能与目标

`createAppDataApplicationModule` 增加可选 `memoryCommit: true`。缺省键集不变。为 true 时追加可枚举键 `commit`，装配已验收的 `createMemoryAppDataCommitPort`。

用户结果：`memoryCommit:true` 后 `module.commit.commitRecord({kind:"create",...})` 建 live 行，且 `hostAdapter==="unavailable"`。

### 1.1 非目标

改 FX-024/030；改 008-A Port 语义；public facade；Host/`app-data@1`；把 008/009 标 ready。

## 2. 必要背景与系统边界

008-A 已给出 Memory 门面。009-C 已证明缺省键不变、可选才加键。本刀用同一模式装 `commit`，不引入 Host port。

N/A：12-005、27-008 Host。`memoryCommit` 缺省不是错误。

## 3. 架构位置与调用链

```text
createAppDataApplicationModule({ ..., memoryCommit: true })
→ 既有服务
→ createMemoryAppDataCommitPort({records,batches,compatibility})
→ frozen keys … + commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-009-D.md
packages/sdk/src/app-data/application/app-data-application-module.ts
packages/sdk/test/item-27/app-data-application-module-commit.test.ts
packages/sdk/test/item-27/fixtures/application-module-commit-v1.json
```

禁止改 Domain、FX-024/030/031、008-A 产品文件、`errors.ts`、`host/**`、`public/**`、008/009 页首。

`OPTIONAL` 追加 `memoryCommit`。控制顺序逐字 §0.9.1.6。

## 5. Contract

### CTR-ITEM-27-011

**Surface：** 既有 `createAppDataApplicationModule`。可选 deps `memoryCommit: true`。为 true 时多可枚举键 `commit`。无 public export。

**输入 / 输出：** 缺省与 009-C 相同。开启后 `module.commit` 与 008-A Port 相同。

**稳定错误：** `memoryCommit` 非 `true` → factory throw `RUNTIME_OPTIONS_INVALID`。无新 application 码。

**Mock / 消费方：** Memory AtomicStore + 008-A Memory port。本 Item test harness。

**版本：** `1`。缺省键集改掉为 breaking。

## 6. 行为与边界

适用 BEH-001 脱敏。N/A：OS sandbox。FX-024 未开 flag 时不变。`commit.hostAdapter` 仍是 `"unavailable"`。

## 7. 验收

`FX-ITEM-27-032` 四行全过。009-A/B/C 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module-commit.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module.test.ts packages/sdk/test/item-27/app-data-application-module-secure.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-application-module.ts packages/sdk/test/item-27/app-data-application-module-commit.test.ts packages/sdk/test/item-27/fixtures/application-module-commit-v1.json
```

DoD：四行绿；无 flag 仍六键；有 flag 七键且 create 不是 Host；009-A/B/C 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 public、改 `hostAdapter`，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，且无 writer 占 `app-data-application-module.ts`。
2. 可选 `memoryCommit` + `commit` 键，再 fixture/test。
3. 跑 §7。
