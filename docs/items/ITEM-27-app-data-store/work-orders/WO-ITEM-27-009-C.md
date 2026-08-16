# WO-ITEM-27-009-C 可选装配 secure commit

> 唯一开工入口。公共事实以 Contract §0.9.1.5 / CTR-ITEM-27-011 与 Behavior §1.10.2 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-009` 第三刀（optional secure） |
| Design anchor / revision | `app-data-application-module-secure-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.9.1.5；CTR-011；BEH-001 + §1.10.2 |
| 前置 | 009-A / 009-B / 004 / 004-B `done/accepted` |
| 迁移分类 | `借鉴` 009-B 第六键 + 004-B getLive；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 6/6；009-A/B 回归 6/6；主 Session scoped self-review Blocker/P1=`0/0`。无 public / `write()` / 008。

**已完成。** 不得改 FX-024。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 009-A / 009-B / 004 / 004-B | **closed** |
| `02` public / composition / 008 | **out of scope** |
| `03` 改 FX-024 / 六键缺省 | **out of scope** |
| `04` Contract §0.9.1.5 | **closed**（本轮写入） |

## 1. 功能与目标

`createAppDataApplicationModule` 增加可选 `secureContent`。缺省时 `Object.keys` 仍是六键。注入合法 `SecureContentHostPort` 后，第七可枚举键 `secure` 装配已验收的 `createAppDataSecureRecordCommitService`。

用户结果：有 port 时一条竖切 register secure v1 → 002-C +1 bump → `module.secure.create` 建 live-v2 行。

### 1.1 非目标

改 FX-024；改 004 产品文件；public facade；`write()`；把 008/009 标 ready。

## 2. 必要背景与系统边界

009-A/B 明确不装配 SecureContent。004-B 已让 create 走 `getLive`。Memory Host 已有 `secure-content@1`。本刀只把可选 port 接到既有 factory。

N/A：12-005、27-008。缺 port 不是错误，只是没有 `secure` 键。

## 3. 架构位置与调用链

```text
createAppDataApplicationModule(deps)
→ 既有六服务
→ 若 deps.secureContent：createAppDataSecureRecordCommitService
→ frozen 六键或七键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-009-C.md
packages/sdk/src/app-data/application/app-data-application-module.ts
packages/sdk/test/item-27/app-data-application-module-secure.test.ts
packages/sdk/test/item-27/fixtures/application-module-secure-v1.json
```

禁止改 Domain、FX-024/010、004 产品文件、`errors.ts`、`host/**`、`public/**`、008/009 页首。

`OPTIONAL` 追加 `secureContent`。控制顺序逐字 §0.9.1.5。

## 5. Contract

### CTR-ITEM-27-011

**Surface：** 既有 `createAppDataApplicationModule`。可选 deps `secureContent`。注入后多可枚举键 `secure`。无 public export。

**输入 / 输出：** 缺省与 009-B 相同。注入后 `module.secure.create/replace/purge` 与 004 相同。

**稳定错误：** 非法 `secureContent` → factory throw `RUNTIME_OPTIONS_INVALID`。无新 application 码。

**Mock / 消费方：** Memory AtomicStore + Memory SecureContent。本 Item test harness。

**版本：** `1`。缺省六键改掉为 breaking。

## 6. 行为与边界

适用 BEH-001 脱敏。N/A：OS sandbox。FX-024 未注入 port 时不变。安全：receipt 无 plaintext。不调用 `write()`。

## 7. 验收

`FX-ITEM-27-030` 四行全过。009-A/B 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module-secure.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-application-module.ts packages/sdk/test/item-27/app-data-application-module-secure.test.ts packages/sdk/test/item-27/fixtures/application-module-secure-v1.json
```

DoD：四行绿；无 port 仍六键；有 port 七键且 bump 后 create 不是 `NOT_FOUND`；009-A/B 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 public、调用 `write()`，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，且无 writer 占 `app-data-application-module.ts`。
2. 可选 `secureContent` + 第七键，再 fixture/test。
3. 跑 §7。
