# WO-ITEM-10-006 技术任务书

> 本页是 ACT-ITEM-10-006 **父页**剩余 pair/later/list mock 编排的唯一开工入口。**不得**新建 `006-E`。实现者只读本页 §0.7、CTR-ITEM-10-068、已验收 006-C/D 捕获姿势、004 leftover `persistHitlPairV1`、004 list。不得把 12-005 / 04-011 / 10-003-A 整页标 ready。不得 Grant / Clock / public TestKit。不得占用 `FX-ITEM-10-002` / `003` / `039`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

006-A～D 已交付 ledger / controller / kit / terminal mock。006-C/D 明文把 **pair / later / list** 标 leftover。004 leftover 已交付 `persistHitlPairV1` 与 session-index list。本页 leftover 剩余唯一产品已交付 **testing `bindMockHitlPairV1`**：捕获 store，方法必须调用 shipped pair persist 与 list，不重写 CAS。Grant / public TestKit / contract suite 整表 **out of scope**。

独立切片保持 `done/accepted`。禁止 `006-E`。不得把 pair 塞进 006-C kit 产品。

主路径 03-010 / 13-005 / 05-007 / 12-005 仍 blocked，本页不借它们标 ready。08-004 leftover 已 done。

## leftover（006 剩余唯一产品，已交付）

**已关闭：** 006-A persistPrepared；006-B ordinary Pending；006-C kit；006-D cancel/expire。

**本轮明确不另冻：**

- **public `@prologue/sdk/testing` export**：out of scope。
- **Grant mint / 003-A fence Host**：out of scope。
- **006-C kit 扩方法**：006-C 函数体禁止改。另开 factory。
- **Clock / `Date.now`**：out of scope。
- **006-E 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
bindMockHitlPairV1({ schemaVersion:1, store })
→ persistPair(raw)  → persistHitlPairV1({ store:captured, ...raw })
→ listEffects(raw) → listEffectSessionIndexV1({ store:captured, ...raw })
→ listPendings(raw) → listPendingSessionIndexV1({ store:captured, ...raw })
```

闭集键恰好 `schemaVersion, store`。`schemaVersion` 恰好 `1`。`store` 必须有可枚举 data-descriptor 函数 `get` 与 `commit`；`Function.prototype.bind` 捕获一次。extra `origin`/`list`/`title`/`Date`/`Grant` → `RUNTIME_OPTIONS_INVALID`。合法输出冻结 `{ persistPair, listEffects, listPendings }`。SOURCE 必须含字面静态 import `persistHitlPairV1` / `listEffectSessionIndexV1` / `listPendingSessionIndexV1`。不得二次实现 CAS。不得 import `host/` / `policy/**`。无 `Date`。

**CTR-ITEM-10-068。** fixture `FX-ITEM-10-043`。不得占用 `FX-ITEM-10-002` / `003` / `039` / `040` / `041`。

允许修改：

```text
packages/sdk/src/testing/mock-hitl-pair.ts
packages/sdk/test/fixtures/item-10/mock-hitl-pair.v1.json
packages/sdk/test/item-10/p0/mock-hitl-pair.test.ts
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/plan.md
```

禁止改 006-A/B/C/D 产品、004 pair 产品、public facade。不得新建 `006-E`。

## 1. 功能与目标

Mock ledger/controller + shared contract suite

> 候选描述。本 leftover 只冻 pair/later/list mock 半边。contract suite 整表仍 out of scope。

## 2. 必要背景与系统边界

004 leftover 已能 pair persist 与 index list。006-C kit 故意不含这两条。本页补独立 factory，测试必须接到 shipped persist/list。later 是 pair 命令 kind，不另开方法。

## 3. 架构位置与调用链

见 §0.7。必须放在 `packages/sdk/src/testing/mock-hitl-pair.ts`。

## 4. 技术逻辑

见 §0.7。测试：bind-ok 后 persistPair 与单独 `persistHitlPairV1` 相等；list extra origin 拒绝；bind 后改原 `store.commit` 仍走捕获实现。006-C 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-10-068。public TestKit / Grant / `006-E` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 bind；persistPair 调 shipped；extra list 键 bind 失败。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/mock-hitl-pair.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/mock-hitl-kit.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/testing/mock-hitl-pair.ts packages/sdk/test/item-10/p0/mock-hitl-pair.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：必须调用 shipped pair/list；无 `006-E`；无 `FX-ITEM-10-002`。

## 8. 失败与恢复

- 越出 §0.7 的 Grant / public TestKit / `006-E` 属于越界。
- 不得借本页把 12-005 / 04-011 / 10-003-A 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-10-043` + 006-C 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `006-E`。
