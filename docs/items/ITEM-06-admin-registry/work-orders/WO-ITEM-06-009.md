# WO-ITEM-06-009 current-tree write-owner graph

> 唯一开工入口。公共事实以 Contract CTR-ITEM-06-009 与 Behavior §BEH-ITEM-06-011 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-009` 第一刀（current-tree write-owner） |
| Design anchor / revision | `admin-write-owner-graph-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | CTR-ITEM-06-009；BEH-011 |
| 前置 | 002 / 004 / 007 `done/accepted` |
| 迁移分类 | `借鉴` ITEM-01 architecture import scan；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 4/4；CLI `WRITE_OWNER_OK cases=6 scan=clean`；主 Session scoped self-review Blocker/P1=`0/0`。无 008 matrix。禁标页未改。

**已完成。** 不得把 06-008 / 06-010 / 08-004 / 10-002 / 12-005 / 13-004 / 27-008 / 27-009 标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 002 / 004 / 007 | **closed** |
| `02` 008 十四行 matrix / `admin-domain-matrix.v1.json` | **N/A**（本刀不消费 008 manifest） |
| `03` 未存在的 domain factory | **out of scope**（只声明当前树已有 writer） |
| `04` Contract CTR-ITEM-06-009 | **closed**（本轮写入） |

## 1. 功能与目标

给当前仓库里**已经存在**的 Admin 写路径钉一张 resource → application owner 图，并用静态 import 扫描拒绝旁路。

用户结果：

- 声明 kind 的 `writeOwner` 可以 value-import `createAdminMutationService` / `createAdminMutationLedger` / `createAdminDeleteService`。
- compat / Tool execute / ITEM-30 migration / 非 owner application 若 value-import 这三个 factory → `WRITE_OWNER_BYPASS`。
- `import type` 收据/类型永远允许。
- 脚本**不**改写任何 import。

### 1.1 非目标

008 十四 factory 聚合；自动改 import；010 public surface；发明新 Admin kind；把禁标页标 ready。

## 2. 必要背景与系统边界

008 仍 blocked（缺 13 个 domain factory）。009 不替代 008。BEH-011 要求 Admin / Tool / compat 走同一 application service；本刀把这条收成可执行的 import 图。

当前树已存在的 value writer：

| kind | owner Item | writeOwner | delegates |
|---|---|---|---|
| `model` | ITEM-03 | `packages/sdk/src/model/admin-registration.ts` | 无 |
| `credential` | ITEM-03 | 同上 | 无 |
| `permission-rule-set` | ITEM-12 | `packages/sdk/src/policy/admin-registration.ts` | 无 |
| `tool` | ITEM-14 | `packages/sdk/src/tool/admin-registration.ts` | 无 |
| `app-data-collection` | ITEM-27 | `packages/sdk/src/app-data/admin-registration.ts` | `packages/sdk/src/app-data/application/memory-collection-reference-truth.ts` |
| `contract` | ITEM-05 | `packages/sdk/src/function/adapters/contract-admin-repository.ts` | 无 |

generic：`packages/sdk/src/kernel/admin/mutation-service.ts`、`packages/sdk/src/kernel/admin/delete-service.ts`。  
kit（非 production writer）：`packages/sdk/src/testing/admin-conformance.ts`、`packages/sdk/src/testing/admin-fixtures.ts`。

未来 kind 增行另开 correction。N/A：12-005、27-008 Host。

## 3. 架构位置与调用链

```text
FX-ITEM-06-006 graph + cases
→ scripts/check-write-owners.mjs
   → evaluate fixture edges
   → scan packages/sdk/src value imports
→ WRITE_OWNER_OK | WRITE_OWNER_BYPASS | WRITE_OWNER_GRAPH_INVALID
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-06-admin-registry/contract.md
docs/items/ITEM-06-admin-registry/behavior.md
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-009.md
docs/items/ITEM-01-repository-governance/roadmap.md
scripts/check-write-owners.mjs
packages/sdk/test/item-06/write-owner.test.ts
packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
```

禁止改 Kernel Admin 产品文件、008/010 页首、禁标页、`host/**`、`public/**`、自动 rewrite import。

控制顺序逐字 CTR-ITEM-06-009。

## 5. Contract

### CTR-ITEM-06-009

**Surface：** `scripts/check-write-owners.mjs`。无 `@prologue/sdk` export。无 runtime Port。

**输入 / 输出：** fixture `FX-ITEM-06-006` 含 graph + cases。fixture 边：`allow` 或 `WRITE_OWNER_BYPASS`。production scan 对 `packages/sdk/src` 的 value import 必须全部落在 graph allowlist。

**稳定错误：** `WRITE_OWNER_BYPASS`、`WRITE_OWNER_GRAPH_INVALID`。无新 Admin business code。

**Mock / 消费方：** 本 Item focused test 与 CI。ITEM-30 只读结果，不得获得 write port。

**版本：** `1`。把未声明 kind 偷偷加入 allowlist、或改成自动 rewrite import 为 breaking。

## 6. 行为与边界

适用 BEH-011。N/A：OS sandbox、CAS、崩溃恢复（静态门，无 I/O 业务状态）。安全：fixture 无密钥/正文。脚本不得 `fs.writeFile` 产品源。

## 7. 验收

`FX-ITEM-06-006` 闭表全过。当前树 production scan 绿。

```bash
node scripts/check-write-owners.mjs --graph packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-06/write-owner.test.ts
git diff --check -- scripts/check-write-owners.mjs packages/sdk/test/item-06/write-owner.test.ts packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
```

DoD：fixture 行绿；production scan 无 bypass；脚本无 rewrite；008/010/禁标页页首不变；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 008 matrix、改禁标页、或自动改 import，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 graph fixture、script、focused test。
3. 跑 §7。
