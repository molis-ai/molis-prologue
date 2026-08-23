# WO-ITEM-03-023 Admin conformance production consumer correction

> 本页是 F-05 production→testing 运行时反向依赖的唯一 consumer correction 需求书。ITEM-06 继续唯一拥有 conformance kit、canonical values 与 testing surface；本页只修 Credential/Model production import 方向并增加全面 runtime-edge gate。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-023` / `CTR-ITEM-03-079` / `BEH-ITEM-03-044`；foreign owner=`CTR-ITEM-06-007` / `BEH-ITEM-06-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 完成等级 | `P0` / 功能可用（生产依赖方向真实修正，行为不变） |
| 已完成前置 | `WO-ITEM-03-005-A` 与 `WO-ITEM-03-007` `done/accepted` |
| 迁移分类 | `适配复用`：下沉已验收内部值实现；vendor copy=`0` |

**完成说明（2026-08-24）：** exact correction allowlist 实现已完成；ITEM-03 focused 54/54、ITEM-06 conformance 23/23、exact strict TypeScript、`ARCHITECTURE_VALID` 与 scoped diff-check 均通过。ITEM-06 唯一 owner 与五类 runtime-edge mutant 已经 fresh scoped review 独立复核，Blocker/P1/P2=`0/0/0`，本页 accepted。

## 1. 功能与目标

`packages/sdk/src/model/admin-registration.ts` 从 `packages/sdk/src/testing/admin-conformance.ts` 值导入 `ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS` 和 `deepFreezeData`。这使生产 Model/Credential Admin composition 在运行时反向依赖 testing；同一 import 中其余 conformance 名称只是类型，不需要搬走。

本修正让 production 可在不加载 testing 运行时模块的情况下构造原样 descriptor/fixture；testing 和 production 仍消费 ITEM-06 的同一 canonical tuple 与 deep-freeze 算法，避免第二 owner 或字节漂移。

用户结果是 production 可在不加载 testing 运行时模块的情况下构造原样 descriptor/fixture；testing 和 production 仍消费同一 canonical tuple 与 deep-freeze 算法，避免第二 owner 或字节漂移。

## 2. 必要背景与系统边界

根因是两个 direct runtime value import，但回归门必须保护完整 production module graph，而不是只保护当前一条 import 语句。ITEM-06 唯一拥有 runner、scenario、adapter/factory types、evidence、exact seven-claim tuple 与 deep-freeze，并把 data-only runtime source 委托到中立 kernel path；ITEM-03 只拥有 Credential/Model registration 与其 dependency-direction gate。

非目标：不修 F-12；不改 ITEM-06 runner/fixtures/scenario；不改 package exports、API Report、README、roadmap 或 ox；不重构 Admin 注册、freeze service、digest 或 error。

## 3. 架构位置与调用链

```text
kernel/admin/conformance-data.ts  (ITEM-06-owned delegated runtime seam)
              ↓                              ↓
model/admin-registration.ts           testing/admin-conformance.ts
      ↓ Credential/Model factory          ↓ runner + admin-fixtures
      └── type-only 实现 ITEM-06 conformance interfaces ──┘
```

## 4. 技术逻辑

1. ITEM-06 Contract/plan/behavior 明确拥有 exact seven-claim tuple、generic `deepFreezeData` 与 testing wrapper，并委托 neutral kernel source；ITEM-03 文档不再声明这些值的 owner。
2. kernel seam 与 testing wrapper 保持 CTR-ITEM-06-007 的 exact tuple identity、claim 顺序与 deep-freeze 行为；现有 testing/admin-fixtures/test import 零改。
3. `admin-registration.ts` 直接 value-import ITEM-06 kernel seam；对 `../testing/admin-conformance.js` 只保留 erased type-only interface edge。
4. 负向门以 TypeScript AST 枚举 static import、export-from、`import = require`、dynamic `import()` 与 `require()`，用 TypeScript module resolution 解析真实目标，再沿 production runtime edges 递归遍历；任一直接或传递到 `src/testing/` 的 runtime edge 都失败。五类 mutant 必须分别证明门真实拒绝，不能用 path substring 或只查顶层 `ImportDeclaration`。
5. 不新增 public/package export，不改 schema/version/error/fixture。受理输入、输出、Mock 与真实消费方均不变。

## 5. Contract

### CTR-ITEM-03-079

- **Surface：** ITEM-03 只冻结 `admin-registration.ts` 的 consumer edge与负向 module-graph gate；`kernel/admin/conformance-data.ts`、testing wrapper及其值语义唯一归 CTR-ITEM-06-007。无新 package export/API Report。
- **输入 / 输出：** ITEM-06 canonical seam → production conformance factory 原 descriptor/fixture/evidence；production source graph → zero testing runtime edges，erased type-only edge允许。
- **稳定错误：** 无新错误。原 conformance setup/contract mismatch/Admin error code、retry/recovery 与触发顺序不变。
- **Mock / 消费方：** Credential/Model production registration 是 ITEM-03 唯一消费方；ITEM-06 runner/admin-fixtures/canonical seam仍由 CTR-ITEM-06-007拥有。Mock 不新增 Host claim。
- **版本：** internal consumer correction；schema 与 public/testing surface version 不变。任一字节、digest 或 runner 结果变化需重开 ITEM-06 Contract review。

## 6. 行为与边界

- 安全：excluded Host claims 不得减少、重排或被 production 自行复制；descriptor/evidence digest 必须回归。
- 并发/幂等/崩溃：helper 纯函数且无共享 mutable state；Admin 现有 CAS、freeze/use、restart 与 race 语义原样由 focused suites 验证。
- 边界：canonical tuple/deep-freeze 完全保持 CTR-ITEM-06-007 语义；ITEM-03 不复制实现或重新解释边界。
- 依赖：production 可对 ITEM-06 conformance interface 保留 erased type-only import，但任何 direct/transitive testing runtime edge 均失败。

## 7. 验收

- 正向：Credential production conformance 十场景全通过，descriptor/evidence 仍包含 exact seven claims。Credential/Model Admin focused suites 保持原 CRUD/query/CAS/restart/race 结果。
- 边界：kernel tuple `Object.isFrozen=true`，testing export 值与 kernel tuple 是同一 object；deep-freeze 委托对 nested array/object、opaque、`Uint8Array` 保持 CTR 语义。
- 负向：TypeScript AST/module graph 从 `admin-registration.ts` 递归检查runtime edges；static import、transitive export-from、`import = require`、dynamic `import()` 与 `require()` 五类mutant分别使测试失败。目标判定使用resolved filesystem boundary，不使用specifier substring。
- 恢复/并发：现有 conformance 的 crash replay、mutation concurrency、freeze/use 场景必须继续通过；本修正不变更事务 owner。
- 表面：package exports/API Report 零 diff，无新 deep import 消费方。

### 7.1 Definition of Done

- ITEM-06 文档明确拥有并委托 kernel runtime seam；ITEM-03 只记录 production consumer correction，不存在双 owner。
- production runtime module graph 对 testing 零runtime edge；testing原导出名/签名、tuple identity/字节/digest、deep-freeze语义、Admin正负/恢复/并发行为不变。
- focused、strict typecheck、architecture 与 scoped diff-check 全部 exit 0；docs gate 结果已如实区分 writer 实现与主 Session README 登记。
- actual diff 仅命中 exact allowlist，无 README/roadmap/ox/export/API Report/F-12/无关并发改动；不 commit。

## 8. 失败与恢复

本 correction 不新增运行时分支。原 conformance setup/contract mismatch/Admin error 保持原码与原顺序；crash replay 与 mutation concurrency 由原 runner 回归。实现回滚只需恢复本 exact allowlist diff，不需要 data migration 或 compatibility shim。

## 9. 开工顺序

1. 先在 ITEM-06 direct plan/contract/behavior 冻结 conformance seam owner与neutral kernel delegation；ITEM-03只冻结consumer correction。
2. kernel seam/testing wrapper保持ITEM-06行为，production拆成kernel value import + testing type-only import。
3. 增加 AST/module-resolution recursive graph gate、identity回归与五类mutants，依次运行 `VAL-ITEM-03-050`、`VAL-ITEM-03-051`、`VAL-ITEM-03-052`、`node scripts/check-docs.mjs` 与 `VAL-ITEM-03-053`。

Exact allowlist 恰好为：

- `docs/items/ITEM-03-model-credential-usage/plan.md`
- `docs/items/ITEM-03-model-credential-usage/contract.md`
- `docs/items/ITEM-03-model-credential-usage/behavior.md`
- `docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-023.md`
- `docs/items/ITEM-06-admin-registry/plan.md`
- `docs/items/ITEM-06-admin-registry/contract.md`
- `docs/items/ITEM-06-admin-registry/behavior.md`
- `packages/sdk/src/kernel/admin/conformance-data.ts`
- `packages/sdk/src/testing/admin-conformance.ts`
- `packages/sdk/src/model/admin-registration.ts`
- `packages/sdk/test/item-03/credential-admin-conformance.test.ts`

禁止修改 README/roadmap、ox/disposition、package exports/API Report、fixture、`admin-fixtures.ts`、ITEM-06 tests/其他production source、F-12相关文件和其他生产代码。docs gate 在主 Session 注册本 WO 的 ITEM README 链接前可精确报告唯一登记缺口，不允许 writer 扩大 allowlist。
