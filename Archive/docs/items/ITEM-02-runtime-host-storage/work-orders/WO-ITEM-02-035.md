# WO-ITEM-02-035 Kernel ExactRef core seam 与 Admin/Host 解耦

> 本 WO 是 R-C 平台底座收窄的第一份串行切片。它只拆开 ExactRef 的共享 value owner 与 Admin error owner，不提前搬迁整个 Admin，也不改变任何产品行为、public/Port Contract、状态机、安全语义、wire、持久化或恢复结果。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-035` / `CTR-ITEM-02-023` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped correction review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-C platform core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-12-010`、`WO-ITEM-02-026`、`WO-ITEM-06-001`、`WO-ITEM-02-007-A`均`done/accepted` |
| 后继 | Admin独立`src/admin/core`归位；Kernel/Host/Storage剩余反向边收窄 |
| 迁移分类 | `适配复用`：复用accepted grammar/canonical bytes，拆分Kernel decoder与Admin error adapter；vendor copy=`0` |
| 风险等级 | `A`：Host安全输入与Effect identity共同消费；fresh scoped review必须Blocker/P1=`0/0` |
| 完成等级 | `功能可用`：内部owner与依赖图纠正；不激活任何新public module |

## 1. 功能与目标

当前`ExactRef<K>` type虽已由`kernel/identity.ts`唯一声明，但value grammar、closed decode与canonical bytes仍包在`kernel/admin/exact-ref.ts`的`AdminError`里。结果是Kernel Effect反向依赖Admin，10个Host生产文件也为通用ref校验运行时加载Admin；平台runtime owner图因此形成`Kernel ↔ Admin ↔ Host/Storage`环。

本刀建立第一个真实Kernel module-local core source：Kernel持有无领域错误的canonical decode/encode result seam；Admin旧入口缩成error-policy adapter；Host与Effect直接消费Kernel。合法值、非法值、canonical bytes、copy/freeze和所有现有外部错误保持逐字等价。

本切片的“唯一”只覆盖全仓canonical preimage/byte encoder/byte decoder，以及本次实际迁移的Kernel/Admin ExactRef facade+tombstone/freeze、Host与Effect调用边界。仓库仍有历史模块内嵌object reader，例如Admin attachment、Composition strategy与Function application；它们是R-C按模块收敛的已知架构债务，不是第二canonical owner，也不在本刀大爆炸迁移。本页不宣称它们已清零；后续对应module-local core WO必须迁到Kernel seam，且当前起禁止新增同类reader。

冻结基线：ITEM-06全suite`13 files / 265 tests`通过；相关Host/Effect focused由只读盘点实跑`188/188`；production architecture为`ARCHITECTURE_VALID`，API baseline matched。

## 2. 必要背景与系统边界

只创建有真实生产代码的目录：

```text
packages/sdk/src/kernel/core/
├── domain/exact-ref.ts
└── index.ts
```

- `kernel/core/domain/exact-ref.ts`拥有canonical kind/id/revision grammar、closed own-data读取、copy/freeze、v1 preimage与canonical-byte decode；本切片触及的consumer不得再复制这些逻辑。
- `kernel/core/index.ts`用明确named export投影内部稳定seam，不使用`export *`，不导出Admin/Host/Storage/Composition/testing。
- `kernel/admin/exact-ref.ts`继续保留当前内部Admin入口，但只把Kernel`invalid`映射为`createAdminError({code:"ADMIN_INPUT_INVALID"})`；它不是第二decoder或旧路径兼容壳，等Admin完整归位时随模块一起迁移。
- Host与`kernel/effect-identity.ts`不得再导入`kernel/admin/exact-ref`。其现有外部错误/result映射不变。

非目标：移动其余Kernel/Admin文件；一次迁移所有历史模块内嵌ExactRef object reader；修改`ExactRef<K>` declaration；改变Tauri command/ACL/Rust；新增public/package export；修改Storage/Composition；把Admin加入RuntimeModuleId或architecture exemption。历史reader只作为后续逐模块收敛债务存在，不得据此新增或复制实现。

## 3. 架构位置与调用链

```text
unknown ref
→ Kernel core decodeExactRefV1
   ├─ ok(detached frozen ExactRef)
   └─ invalid(frozen, no input/error leak)
      ├─ Admin adapter → ADMIN_INPUT_INVALID
      ├─ Host decoder  → existing Host reject/result
      └─ Effect input  → existing invalid result

validated/ref-shaped input
→ Kernel core encodeCanonicalExactRefV1
→ exact v1 bytes or invalid

unknown canonical bytes
→ Kernel core decodeCanonicalExactRefBytesV1
   ├─ ok(detached frozen ExactRef；bytes逐字canonical)
   └─ invalid(frozen, no parse/error/input leak)
```

Kernel core不依赖Admin、Host、Storage、Composition、adapter、testing或public。Admin与Host只能消费Kernel result，不能各自重建regex、key table或preimage。

## 4. 技术逻辑与 allowlist

允许修改：

```text
packages/sdk/src/kernel/core/domain/exact-ref.ts
packages/sdk/src/kernel/core/index.ts
packages/sdk/src/kernel/admin/exact-ref.ts
packages/sdk/src/kernel/admin/tombstone.ts
packages/sdk/src/kernel/admin/freeze-service.ts
packages/sdk/src/kernel/effect-identity.ts
packages/sdk/src/host/physical-capability.ts
packages/sdk/src/host/tauri/{authorization-grant,authorized-root,command,dispatch-fence,
  file-write,files,host-sandbox,model-network,permission-snapshot-relation}.ts
packages/sdk/test/item-02/exact-ref-kernel.test.ts
packages/sdk/test/item-02/host-physical-capability.test.ts
packages/sdk/test/item-10/p0/{effect-identity-request,effect-identity-binding}.test.ts
packages/sdk/test/item-06/exact-ref.test.ts
docs/product/architecture.md
docs/items/ITEM-02-runtime-host-storage/{README,plan,contract,behavior}.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-035.md
docs/items/ITEM-06-admin-registry/{plan,contract}.md
docs/items/ITEM-01-repository-governance/roadmap.md # accepted后主Session同步
```

现有测试只允许改canonical internal import path或增加Kernel direct oracle；不得删case、mutant或literal digest。禁止修改Host contract、Storage、Composition、package/export manifest、API baseline、fixture expected、Tauri bridge/command map/ACL与Rust。

## 5. Contract

### CTR-ITEM-02-023

- **Surface：** source-internal `decodeExactRefV1`、`encodeCanonicalExactRefV1`、`decodeCanonicalExactRefBytesV1`及frozen discriminated result；经`kernel/core/index.ts`明确导出。无package public export。
- **输入 / 输出：** input unknown + expected kind。success返回detached frozen ref或fresh bytes；invalid只返回无输入内容的frozen discriminant。byte decode只接受exact `Uint8Array` + fixed native `ArrayBuffer`；Proxy、own `buffer` descriptor、typed-array/ArrayBuffer subclass、SharedArrayBuffer、resizable或detached buffer均零hook、fail closed。
- **Grammar/bytes：** plain object；own enumerable data keys恰好`kind/id/revision`；kind UTF-8 `1..64`及既有kebab regex；id UTF-8 `1..256`及既有safe regex；revision integer`1..2147483647`；preimage tag、NUL、JSON key order和escaping逐字不变。byte decoder必须使用strict UTF-8并逐字比较重新编码结果，拒绝错tag、malformed UTF-8、额外/trailing bytes、非canonical JSON/key order/escaping与其他可解析但非canonical表示。
- **稳定错误：** Kernel不抛领域错误。Admin wrapper非法仍`ADMIN_INPUT_INVALID / never / fix_input`；Host与Effect维持当前catch/result归一。
- **Mock / 消费方：** Kernel oracle、Admin 125-case oracle、Host Tauri adapters、physical capability、Effect identity。Mock不扩安全声明。
- **版本：** topology/decoder revision`1`。第二canonical decoder/encoder、public export、grammar/bytes或错误映射变化需Contract review；既有模块内嵌object reader按R-C逐模块迁移，不构成允许新增的兼容表面。

## 6. 行为与边界

合法输入任意key顺序都生成同一fresh canonical bytes；合法canonical bytes只由Kernel byte decoder还原为detached frozen ref。returned ref与input不alias且deep-enough frozen。null/array/class/null-prototype/继承/extra/symbol/accessor/revoked Proxy/错kind/非法UTF-8边界/id/revision、malformed/trailing/noncanonical bytes，以及typed-array own accessor/subclass/Shared/resizable/detached storage全部稳定invalid，不能执行getter/Proxy trap、泄漏path/正文或把input挂进result。并发与重复调用纯确定、无Clock/random/I/O/cache；失败后clean input不受污染。

该切片不写状态，因此crash/restart、CAS、lease与reconciliation为N/A；它必须保持调用方既有失败触点和外部结果，不能用exception类型变化影响Host/Effect observable behavior。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/exact-ref-kernel.test.ts \
  packages/sdk/test/item-02/shared-kernel-type-owner.test.ts \
  packages/sdk/test/item-02/host-physical-capability.test.ts \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-06/exact-ref.test.ts \
  packages/sdk/test/item-10/p0/effect-input-hash.test.ts \
  packages/sdk/test/item-10/p0/effect-identity-request.test.ts \
  packages/sdk/test/item-10/p0/effect-identity-binding.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/kernel/core/domain/exact-ref.ts packages/sdk/src/kernel/core/index.ts \
  packages/sdk/src/kernel/admin/exact-ref.ts packages/sdk/src/kernel/admin/tombstone.ts \
  packages/sdk/src/kernel/admin/freeze-service.ts packages/sdk/src/kernel/effect-identity.ts \
  packages/sdk/src/host/physical-capability.ts packages/sdk/src/host/tauri/*.ts \
  packages/sdk/test/item-02/exact-ref-kernel.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
! rg -n 'kernel/admin/exact-ref\\.js' packages/sdk/src/kernel packages/sdk/src/host
```

Topology oracle还必须证明Kernel core只依赖Kernel core/identity，`core/index.ts`无`export *`与foreign export；全树ExactRef preimage/canonical-byte parser只有Kernel owner；oracle至少扫描production tree中的preimage tag与等价byte parser特征，不能只按exported function名称计数；本次触及的Admin wrapper/reader、Host与Effect不得再复制object grammar。历史未触及模块内嵌object reader不计为本刀已清零，也不得被测试描述成第二canonical owner已消失。

Definition of Done：上述focused/strict/architecture/API/docs/diff全绿；Admin 125-case与Host/Effect结果不退化；Kernel→Admin、Host→Admin ExactRef runtime边均为0；canonical preimage/byte parser全树唯一；本次迁移边界无第二object decoder；fresh scoped review Blocker/P1=`0/0`。其余历史模块内嵌object reader留给对应R-C module WO，不计入本刀完成声明。

验收结果（2026-08-24）：WO focused `8 files / 193 tests`、ITEM-06 full `13 files / 265 tests`与strict TypeScript均通过；其中Tauri production adapter contract `14/14`。`ARCHITECTURE_VALID`，API baseline/candidate digest同为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`，`DOCS_VALID items=36 workOrders=1320 ready=1002 incomplete=318`，`git diff --check`通过。首次review发现两个Admin byte parser；纠偏后再次发现hostile typed-array getter风险与过宽全树object-reader声明。revision 3分别以Kernel canonical-byte decoder、captured intrinsic admission和诚实分期边界修复；最终fresh correction review Blocker/P1/P2=`0/0/0`，未决问题为空。

## 8. 失败与恢复

若需要改变public/Port、grammar/bytes、Admin error、Host error、Effect identity、wire/ACL/Storage/状态机，立即停止并进入Contract review。测试失败时整刀恢复到旧owner，不保留双decoder、half import或barrel shim；不得通过scanner exemption、catch-all或复制regex恢复绿色。

## 9. 开工顺序

1. 先建立Kernel object/byte result seam与direct oracle。
2. 将Admin入口改为thin error adapter并跑125-case oracle。
3. 将Effect和10个Host consumer切到Kernel seam，跑focused回归。
4. 跑strict/architecture/API/docs/diff；fresh review通过后再由主Session更新roadmap、页首状态并checkpoint。
