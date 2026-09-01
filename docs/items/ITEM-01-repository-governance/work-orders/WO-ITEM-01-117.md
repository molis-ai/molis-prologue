# WO-ITEM-01-117 Private runtime graph retarget after PolicyReceipt leftover-pin

> `WO-ITEM-12-014` 新增 `policy/adapters/m2-memory-policy-receipt.ts` 并让 composition 静态 import。private 图 559→560，tarball 622→623。existing CLI 否则 `PROVENANCE_INCOMPLETE`。本页只改 ITEM-01 闭集计数与 focused Gate 0 测试。不改 public specifier、不解冻 05-007 / 03-012 / 12-005，不宣布 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-117` / `CTR-ITEM-01-132` / `BEH-ITEM-01-114` / Gate 0 count |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。CLI `item-12-014-observe-2` VERIFIED 623-path digest `sha256:9a4622c9098f23831f25440afe851031a67b56e37d26f95136dc889d5bd7ce47`。12-014 persist 已观察 `NETWORK_DENIED`。不把 M2 标 complete |
| 设计复核 | coordinator scoped A 级机械计数 `ACCEPT 0/0/0` |
| 实现复核 | 实测 CLI VERIFIED 623；private 560 |
| 风险 / 完成等级 | `A` / `功能可用：HEAD 可打含 memory PolicyReceipt 的 VERIFIED tarball` |
| 直接前置 | `WO-ITEM-01-116`、`WO-ITEM-12-014` 均已实现 |
| 后继 | 12-014 persist 只读；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 01-116 计数门；vendor copy=`0` |

## 1. 功能与目标

12-014 增加 in-memory PolicyReceipt adapter 并被 `m2-runtime.ts` import。559/622 闭集让 `build-sdk-rc` `PROVENANCE_INCOMPLETE`。

完成后：private JS exact 560；tarball exact 623；含 `package/dist/policy/adapters/m2-memory-policy-receipt.js`。算术 `1+62+560=623`。sourceInputDigests 1139→1140。ls-tree `packages/sdk/src` 1057→1058。

非目标：改 composition 接线；解冻 03-012/12-005；M2 complete。

## 2. 必要背景与系统边界

01-116 冻 559/622。本页 additive supersede 该闭集。不改两 root。

## 3. 架构位置与调用链

existing `build-sdk-rc.mjs` 闭集计数。无新 SDK export。

## 4. 技术逻辑

1. `PRIVATE_RUNTIME_SOURCE_COUNT` 559→560；`PACKAGE_FILE_COUNT` 622→623。
2. durable-gate0 / actual-tarball / reproducible-build 同步 560/623、1140、1058；tar 含 memory-policy-receipt.js。
3. 不改 scanner、public compile map。

## 5. Contract

### CTR-ITEM-01-132

- **Surface：** existing `scripts/build-sdk-rc.mjs` 闭集计数与 focused Gate 0 测试。
- **输入 / 输出：** current HEAD（含 12-014）+ 合法 external scratch → VERIFIED；private 560；tar 623；含 memory-policy-receipt.js。
- **稳定错误：** 沿用 `PROVENANCE_INCOMPLETE`。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** 12-014 persist 只读。Memory Host 不是本条证据。
- **版本：** `1`。additive supersede CTR-ITEM-01-131 的 559/622。改回 559/622 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 CLI | current HEAD | VERIFIED；560；623；含 memory-policy-receipt.js |
| 负向旧计数 | 559/622 | `PROVENANCE_INCOMPLETE` |
| 边界 Gate 0 | `createRuntime({})` | 仍 `RUNTIME_OPTIONS_INVALID` |

设计允许：

```text
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-117.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
scripts/build-sdk-rc.mjs
packages/sdk/test/item-01/durable-gate0-candidate.test.ts
packages/sdk/test/governance/actual-tarball-runtime.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
```

禁止：改 12-014 接线；03-012；push。

## 7. 验收

```bash
node scripts/build-sdk-rc.mjs --scratch '<empty external>' --build-id item-12-014-observe-1
```

DoD：

- [x] private 560；tar 623；含 `m2-memory-policy-receipt.js`
- [x] 旧 559/622 不得冒充含 12-014
- [x] persist 归 12-014

## 8. 失败与恢复

计数错只回滚本页。不解冻 12-005。

## 9. 开工顺序

1. 改闭集计数。
2. 同步 focused tests。
3. CLI VERIFIED。
4. 12-014 persist。
