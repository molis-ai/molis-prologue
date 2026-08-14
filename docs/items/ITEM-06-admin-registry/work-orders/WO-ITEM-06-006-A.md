# WO-ITEM-06-006-A 技术任务书（opaque attachment identity correction）

> 这是本 Work Order 的唯一技术需求书。本页只修正 executable attachment callback 的运行时 identity allowlist；不修改 descriptor、digest、generation、lease、detach、restart 或 error 状态机。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-006-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final Sol review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；三条 direct gate 全绿 |
| 优先级 / Milestone | `P0 correction` / `M2` |
| 前置 | `WO-ITEM-06-001`、`WO-ITEM-06-006` 均 `ready / done / accepted` |
| Contract 基线 | ITEM-06 Contract `1.0.0-rc.16` / executable attachment protocol `1` |
| 兼容裁决 | internal input widening；现有 function callback 的类型、bytes、状态与错误不变；无 package export/API Report/SemVer 变更 |

**验收裁决：`ready / done`，final Sol review=`ACCEPT`。** focused Vitest 保持原14/14顶层CASE并真实执行`OBJ-01～07`/`PRIM-01`与M01～M10；strict TypeScript与scoped diff-check均exit 0。runtime allowlist、原reference lease、primitive/null deny、single Map/two counters、detach/ABA/restart/error/preimage全部通过独立复审，fixture未修改，未决项为无。

## 1. 功能与目标

accepted `ExecutableAttachmentRegistry<K, Callback>` 的 TypeScript 泛型从未约束 `Callback` 为函数，但 actual `attachment-registry.ts` 在运行时只接受 `typeof callback === "function"`。ITEM-03 Provider adapter 是 frozen plain object；为复用每 Runtime 唯一 attachment owner，不能把它包成 callable、建立 object→function cache、复制 identity，或由 ITEM-03 再建 registry。

本 correction 把合法 callback identity 的**运行时集合**精确扩大为function或non-null object；不新增名为`ExecutableAttachmentIdentity`的type alias，也不收窄现有generic `Callback`。完成后，registry可原样保存Provider adapter object，并继续对现有Tool/Skill/Hook function callback保持byte-for-byte与behavior-for-behavior兼容。

## 2. 必要背景与系统边界

accepted CTR-ITEM-06-006已经拥有完整descriptor、single-slot owner、generation、receipt/use lease、detach guard与restart状态机；本页只纠正它的runtime identity入口。ITEM-03 Provider object是第一个真实consumer，但本页仍是generic kernel correction，不导入或解释Provider类型。

## 3. 架构位置与调用链

唯一链路固定为：

```text
Runtime composition
→ createExecutableAttachmentRegistry(runtime identity)
→ domain facade attach(full descriptor, same opaque identity)
→ ITEM-06 unique slot Map / generation / receipt
→ resolveUseLease(full descriptor)
→ same opaque identity in ITEM-06 lease
→ domain consumer before dispatch
```

- ITEM-06 仍唯一拥有 slot Map、`Object.is` identity comparison、generation、lease sequence、receipt/lease preimage、detach receipt guard、ABA 与 restart 语义。
- domain facade 只能传入原 identity 并投影结果；不得创建 wrapper、bind function、WeakMap/cache、第二 Map、第二 receipt/lease digest或 tombstone。
- registry 不获得 callback executor、Provider protocol、dispatch、Policy、Host 或 durable owner。

## 4. 技术逻辑

### 4.1 唯一输入变化

`attach.callback` 只有以下值合法：

```ts
function isOpaqueAttachmentIdentity(value: unknown): boolean {
  return typeof value === "function" || (typeof value === "object" && value !== null);
}
```

实现可以内联等价 predicate；不得导出新 helper/type。除此之外不读取 callback。

合法：ordinary/async/generator/class function、plain/frozen object、array、typed array、Date、class instance、Proxy（只要 `typeof` 本身得到 object/function）。registry 不声称这些值安全可执行；它只持有 opaque identity。

非法：`undefined`、`null`、string、number、boolean、bigint、symbol。非法值仍在 slot lookup/counter allocation 前返回 fresh `ADMIN_INPUT_INVALID`。

### 4.2 Identity 与不可观察边界

- same callback retry 仍只用 `Object.is(input.callback, storedCallback)`；不改为 deep equality、descriptor equality、brand、constructor或 stringification。
- registry 不读 property/ownKeys/prototype/name、不中转 getter/Proxy trap、不调用、不clone、不bind、不freeze、不serialize、不hash callback。
- callback 不进入 descriptor bytes、slot key、receipt/lease preimage、error、log、fixture或 persisted row。
- `AttachmentUseLease.callback` 必须与 attach 输入 `Object.is` 相同；outer lease和metadata仍冻结，callback本体保持未改写。
- `Object.is` 是 callback 上唯一允许的 identity operation；descriptor 的 closed parsing仍按 accepted WO-006，不属于本 correction。

### 4.3 不变的状态与错误

以下全部逐字沿用 WO-006：一个 private slot Map、两个 positive bigint counter、full descriptor、same-identity replay、different-identity duplicate、descriptor drift mismatch、resolve lease、detach receipt guard、detach→reattach ABA、issued lease不追溯撤销、restart empty、redaction。

没有新 error code。object identity 合法后与 function 走相同分支；primitive/null identity 唯一为 `ADMIN_INPUT_INVALID`。任何 attempt 失败均不消耗 generation/lease sequence，也不替换现有 slot。

## 5. Contract

### CTR-ITEM-06-006

**Surface：** `ExecutableAttachmentRegistry<K, Callback>` 的internal runtime callback identity validation；`attach → resolveUseLease → detach`其他surface不变。

**输入 / 输出：** 输入full descriptor与opaque callback identity；identity精确允许function或non-null object。输出仍为schema-1 attachment receipt/use lease，lease callback与attach input保持`Object.is`同一reference；descriptor、receipt/lease bytes、generation与sequence完全沿用accepted source。

**稳定错误：** null或primitive identity为`ADMIN_INPUT_INVALID`；same descriptor不同identity为`ATTACHMENT_DUPLICATE`；descriptor/receipt drift为`ATTACHMENT_MISMATCH`；missing slot为`ATTACHMENT_MISSING`；internal accepted primitive违约为`CONTRACT_MISMATCH`。没有新code或trigger漂移。

**Mock / 消费方：** 现有function callback consumers与fixture保持；test-local object/primitive oracle验证widening。真实consumer为Runtime composition、Contract/Tool/Skill/Hook/Provider及WO-005 pre-dispatch use；它们不得建立wrapper/cache/第二identity。

**版本：** executable attachment protocol/schema仍为`1`；这是internal input widening，existing function behavior兼容；无package export/API Report/SemVer变更。

### 5.1 Exact 文件范围

只允许修改：

1. `packages/sdk/src/kernel/admin/attachment-registry.ts`
2. `packages/sdk/test/item-06/attachment-registry.test.ts`

必须零修改：

- `packages/sdk/test/fixtures/item-06/attachment-restart-v1.json`；现有 descriptor/generation/restart literal oracle 与 callback-free fixture保持不变；
- 其他 ITEM-06 source/test、Admin error/SHA/ExactRef owner、package export/API Report；
- ITEM-03 或任一 domain facade/product source。

## 6. 行为与边界

原 `CASE-01～14`、fixture cardinality、receipt/lease literal digest、source-boundary assertions全部保持。只在 current focused test 内增加下列 correction subcases：

| ID | 输入 | Exact oracle |
|---|---|---|
| `OBJ-01` | frozen plain object first attach | 成功；callback未读/未调用；lease callback `Object.is` 原对象 |
| `OBJ-02` | same descriptor + same object retry | 返回原 receipt object；generation不增加 |
| `OBJ-03` | same descriptor + different object | `ATTACHMENT_DUPLICATE`；原对象仍由下一 lease返回 |
| `OBJ-04` | object lease后detach | issued lease仍持有原对象；new resolve `ATTACHMENT_MISSING` |
| `OBJ-05` | detach→same descriptor reattach another object | new receipt；old detach guard为`ATTACHMENT_MISMATCH`；new object仍可resolve |
| `OBJ-06` | new registry/restart | reattach前missing；exact reattach原对象产生new receipt |
| `OBJ-07` | object带throwing getters / `toString` / `valueOf` | 所有计数0；registry不触发；attach/resolve成功 |
| `PRIM-01` | `null/undefined/string/number/boolean/bigint/symbol`逐个attach | 全部 `ADMIN_INPUT_INVALID`；slot/counter不变；error零泄漏 |

现有fixture与variant名字保持不变，但test-local constructor必须随allowlist纠正：`callback-non-callable`改用primitive或null，不再用现在将成为合法值的plain object；`private-marker`改用`Symbol(PRIVATE_MARKER)` primitive，证明invalid error不读取或字符串化symbol description。两者都不得用带property/getter的object假装invalid。

实现必须杀死：

- M01 保留 function-only predicate；
- M02 接受 `null`；
- M03 用truthiness接受primitive；
- M04 object clone/wrapper/bind导致lease identity变化；
- M05 读取 object property/prototype/name/toString；
- M06 freeze/seal callback；
- M07 callback进入digest/error/log；
- M08 object retry分配new generation；
- M09 different object替换slot；
- M10 为object新增第二Map/WeakMap/cache。

## 7. 验收

全部命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `0`。

### VAL-ITEM-06-025 focused Vitest（180s）

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

必须保持14个顶层CASE通过，并执行 `OBJ-01～07`、`PRIM-01` 与 M01～M10。

### VAL-ITEM-06-026 strict TypeScript（120s）

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

### VAL-ITEM-06-027 exact scoped diff（60s）

```json
["git","diff","--check","--","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

Reviewer另读 scoped diff，确认只有两文件且 fixture SHA/contents未变；不以全树dirty或其他Item结果代替本门。

## 8. 失败与恢复

实现若仍拒绝plain object、开始读取callback属性、改变任何literal digest/counter/error/fixture，或diff超出exact两文件，必须停止并回退本correction，不得通过放宽fixture或修改domain consumer补救。所有失败都发生在process-local同步调用；不存在durable partial commit。slot已成功写入而test assertion失败时只销毁该test registry，不能把观察结果持久化或生成repair path。

Definition of Done 与 handoff：

- [x] runtime allowlist精确为non-null object或function；primitive/null全部拒绝。
- [x] object/function都只通过`Object.is`参与identity，lease返回原reference。
- [x] existing 14 CASE与literal digests不变，新增object/primitive/mutant矩阵全过。
- [x] source仍只有一个slot Map、两个counter；无wrapper/cache/WeakMap/第二identity。
- [x] 三条direct validation exit 0；scoped diff exact两文件。
- [x] reviewer记录该correction `done / accepted` 后，ITEM-03 WO-001-A才允许从`blocked`改为`ready`执行。

Handoff只包含两文件scoped diff、三条validation结果与无未决问题。不得借本WO实现ITEM-03、修改domain facade或提前把依赖它的WO签为可执行。

## 9. 开工顺序

1. 复核WO-006 accepted source与unchanged fixture SHA；确认只有runtime function predicate阻挡object identity。
2. 在exact source文件替换为non-null object/function predicate，不改其余control order。
3. 在现有focused test内加入OBJ/PRIM/mutants，把`callback-non-callable` constructor改为primitive/null、`private-marker`改为带marker description的Symbol；fixture零修改。
4. 依次运行`VAL-ITEM-06-025/026/027`，复核exact两文件diff与literal digests。
5. 独立review标记本WO `done / accepted`；只有此后才允许ITEM-03 WO-001-A从execution blocked改为ready。
