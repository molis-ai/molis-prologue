# WO-ITEM-02-002-E — Shared kernel runtime-error source owner amendment

> 这是本 Work Order 的唯一开工入口。它只迁移已验收的稳定 error type/policy/factory 的 source owner；不改 code、shape、policy、message、package surface 或任何 Host 行为。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002-E` |
| Design anchor / revision | `shared-kernel-runtime-error-owner-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 唯一 owner | ITEM-02 shared kernel runtime-error owner |
| Contract / Behavior | `CTR-ITEM-02-002` / `BEH-ITEM-02-011` |
| 已完成前置 | `WO-ITEM-02-002`、`WO-ITEM-02-002-A`、`WO-ITEM-02-002-C` |
| 解锁消费方 | `WO-ITEM-04-002-A`，继而 `WO-ITEM-04-002`、`WO-ITEM-01-003` |

## 1. 功能与目标

### 1.1 用户结果

Kernel、Application、Ports、Storage 与 Host 继续抛出同一个字节级等价的 `RuntimeHostError`，但不再要求 Kernel/Application 反向依赖 `host/errors.ts`：

- 新建 `packages/sdk/src/kernel/runtime-error.ts` 作为现有 error type、closed code/policy 与 `createRuntimeHostError` 的唯一 declaration/implementation owner；
- `packages/sdk/src/host/errors.ts` 只保留 exact named value/type compatibility re-export，现有 Host/Storage consumer 零修改；
- `kernel/clock.ts` 直接从同层 owner 导入 factory，消除 Kernel → Host 反向 edge；
- 后续 Session Application 可以直接消费 kernel error owner，不复制 policy、不用 scanner exemption。

### 1.2 为什么不在 Session 修补

`RuntimeHostError` 已同时承载 Runtime、Host、Clock、Storage 与 SecureContent 的公共稳定失败事实。Session 若重写同一 code/policy，或通过 `SessionEffectsPort` 转出一个万能 error factory，都会形成第二 owner。把 Host factory 用一层 re-export 隐藏到 Session Port 也只是 dependency laundering。因此本 upstream amendment 是唯一先行修订。

### 1.3 非目标

- 不重命 `RuntimeHostError*`，不改 error `name="RuntimeHostError"`、enumerability、freeze 或 context 规则。
- 不新增/删除 code、retry/recovery policy、safeRef/causeRef/currentRevision 关系。
- 不改 Host Contract、manifest、transport、Storage/Session 产品逻辑、package exports 或 API report。
- 不建 barrel、registry、generic `invoke/fail(code)` Port、第二 factory 或 scanner exemption。

## 2. 必要背景与系统边界

### 2.1 Revision 1 裁决

revision 1 candidate 已完成 production owner migration，strict TypeScript validation 通过；四 suite exact run 为 `45/46`，唯一失败是 accepted predecessor `atomic-contract-amendment.test.ts` 的 `CASE-A12` 仍以 source regex 要求 `host/errors.ts` 本地声明 `export function createRuntimeHostError`。这与 revision 1 同时冻结的“Host compatibility-only”及其 read-only test 范围互相冲突。

裁决固定为：Kernel 唯一 owner Contract 权威不回退；不把 implementation 搬回 Host，不增加 wrapper/第二 factory，不删除或放宽任何 Atomic/error oracle。revision 2 只把该 accepted predecessor test 纳入第五个 write allowlist，并定点更新 `CASE-A12` 的 owner/runtime-export 静态断言。

### 2.2 Exact edit starting point

实现前逐一核对下列 current bytes；任一漂移则零写入。前四项是 revision 1 `changes_requested_edit_starting_point`，不是 accepted output；执行者必须从这些 bytes 继续，不得重新迁移或静默替换。第五项是 accepted predecessor test preimage。

| Input | SHA-256 | 状态 /用途 |
|---|---|---|
| `packages/sdk/src/kernel/runtime-error.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | `changes_requested_edit_starting_point`；已完成唯一 type/policy/factory owner migration；本 revision read-only |
| `packages/sdk/src/kernel/clock.ts` | `417b02a9475f4c6e414a82547d46e6f6a9a8b81c9e9474b4af0af93ea188e545` | `changes_requested_edit_starting_point`；已改同层 error import；本 revision read-only |
| `packages/sdk/src/host/errors.ts` | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` | `changes_requested_edit_starting_point`；已是 compatibility-only；本 revision read-only |
| `packages/sdk/test/item-02/runtime-error-owner.test.ts` | `0a47712ccd9bb1fddda84bbba747729bf10a0c7867fa08d7ad90e4cebaeed94e` | `changes_requested_edit_starting_point`；独立 owner/runtime/descriptor oracle；本 revision read-only |
| `packages/sdk/test/item-02/atomic-contract-amendment.test.ts` | `31fc8522a801a2d6e03886762468395423da3f44b6038da11f03aab00ddcb357` | accepted predecessor；只允许定点修改 `CASE-A12` owner/runtime-export source assertion及其最小 source-read support |
| `packages/sdk/test/item-02/handshake.test.ts` | `bc51c2fb9792d4f8e071f330ed9707a9b28c4e351cc332a9cc315d919243c4ca` | Host compatibility regression；read-only |
| `packages/sdk/test/item-02/clock-validation.test.ts` | `0f201ad9b842f2ae4c560a422881c37a5b493ada7005e3f19b54fc6d914a9452` | Clock error regression；read-only |
| root `package.json` | `f370a52b108dc387379230444e9da3382257d4958c9c493c0eb336fa5e8208da` | Node `24.14.0`、TS `5.9.3`、Vitest `4.1.10` pins |

全仓 source-level owner assertion audit 只发现 `CASE-A12` 仍要求 Host local factory；`runtime-error-owner.test.ts` 已按当前 Contract检查 Kernel 唯一实现、Host exact compatibility source与同一 runtime function。历史 accepted WO 对当时 `host/errors.ts` owner 的描述只记录 predecessor preimage，不是 post-amendment source gate，不在本 revision 批量改写。

本 WO accepted 后 reviewer 必须回填五个 allowlist output SHA；上表 digest 只是 revision 2 edit preimage，不是后继可继续引用的“latest”。

## 3. 架构位置与调用链

```text
kernel/runtime-error.ts                         [sole type/policy/factory owner]
  ↑ kernel/clock.ts                           [same-layer direct consumer]
  ↑ application / ports / storage consumers  [architecture-approved]
  ↑ host/errors.ts                            [compatibility re-export only]
      ↑ existing Host/Storage/test imports      [unchanged source path]
```

`host/errors.ts` 不能拥有 local declaration、policy table、wrapper factory 或 runtime branch；它的 value export 必须与 kernel source export 为 `Object.is` 同一 function。Kernel source 不得 import `host/**`、`storage/**`、`session/**` 或 adapter/provider。

## 4. 技术逻辑

### 4.1 Exact source migration

1. 保持 revision 1 candidate 已完成的 exact migration：`host/errors.ts` 原有全部 type、policy、validation、instantiation 与 factory 语义只存在于 `kernel/runtime-error.ts`；NodeNext specifier、runtime exports、descriptor、error stack redaction、recursive freeze 与 invalid-input fallback 不变。
2. `host/errors.ts` 只允许 exact named compatibility exports：

```ts
export { createRuntimeHostError } from "../kernel/runtime-error.js";
export type {
  RuntimeHostError,
  RuntimeHostErrorCode,
  RuntimeHostErrorRecovery,
  RuntimeHostErrorRetry,
} from "../kernel/runtime-error.js";
```

3. 保持 `kernel/clock.ts` 从 `./runtime-error.js` 直接导入 `createRuntimeHostError`；其他 bytes/exports/validation 语义不变。
4. 保持 `runtime-error-owner.test.ts` 的 TypeScript compiler API 独立检查与 runtime identity、closed code/context matrix、descriptor oracle不变；它不能因 `CASE-A12` 修改而删减、被替换或自证。

### 4.2 CASE-A12 exact amendment

`atomic-contract-amendment.test.ts` 除下列定点修改外 bytes 不变：

1. 增加对 `../../src/kernel/runtime-error.ts` 的 read-only source text；不得 import新的 production API，也不得改 `createRuntimeHostError` 仍从 Host compatibility path消费的 runtime regression。
2. `CASE-A12` 分别统计 Kernel 与 Host 的 local runtime declarations：Kernel 必须且只本地 `export function createRuntimeHostError`；Host local runtime declaration必须为空，并且 raw source必须是从 `../kernel/runtime-error.js` 对该 factory 的 exact named value re-export。
3. 保留 `Object.keys(hostErrorSource) === ["createRuntimeHostError"]`，从而同时证明 compatibility runtime surface未丢失；不得用只读 source regex代替该 runtime oracle。
4. 现有 Atomic forbidden-source oracle不能因 implementation owner迁移而变窄：它必须覆盖 Kernel implementation source与Host compatibility source的合并输入；`contractRuntimeDeclarations`、`AtomicStorePort` interface、Contract 内 Atomic implementation forbidden regex、`BOOLEAN_CODEC`、`DELETE_RECEIPT` 及 `CASE-A01～A11` 全部保持。
5. 不允许删除、skip、only、rename、合并 case，不允许放宽 regex 到“存在任一 owner”或依赖 `runtime-error-owner.test.ts` 的结论。

### 4.3 Error/API/preimage invariants

- public/internal symbol names、type fields、code union、factory parameters/return、`name/message/code/retry/recovery/context` exact。
- `REVISION_CONFLICT` 仍必须且只可带 `currentRevision`；invalid code/context 仍返回无 context 的 `HOST_RESPONSE_INVALID`。
- no raw cause/stack/source/path/secret；error 仍 fresh、frozen，所有 enumerable own keys exact。
- Host compatibility value export 不包 wrapper，因此 `Object.is(host.createRuntimeHostError,kernel.createRuntimeHostError) === true`。
- 不增加 package specifier/public member；source-path relocation 是 internal owner amendment，现有 Host import compatibility 保持。

## 5. Contract

### CTR-ITEM-02-002

- **Surface：** `kernel/runtime-error.ts` 唯一 source-export现有 4 types + 1 factory；`host/errors.ts` 只 exact named compatibility re-export。
- **输入 / 输出：** 完全沿用 accepted error code/context 输入与 frozen safe error 输出；无 protocol/wire/package 变化。
- **稳定错误：** 本 amendment 不增 error；source/preimage/AST/runtime identity/descriptor 不符时 validation fail closed。
- **Mock / 消费方：** independent AST + runtime oracle；Host/Clock/Storage/Session 只消费同一 owner。Mock 不能因 factory 存在声称 Host 安全。
- **版本：** error wire/shape/policy不变；compat source path 保持；owner location/exports 再变需 contract review。
- **Legacy conformance：** accepted predecessor test若静态断言 source owner，必须同时要求 Kernel local implementation唯一、Host local implementation为零且 compatibility runtime export identity保持；不得把旧 owner regex当作回退 production Contract 的依据。

## 6. 行为与边界

- `BEH-ITEM-02-011` 保持：所有失败只有稳定 code + safe context，无 raw cause/secret/path/stack。
- 同一 input 两个 source path产生 descriptor-equivalent fresh error；compatibility export 与 kernel export function identity 相同。
- malformed/duplicate owner、Host local implementation、Kernel → Host edge、wrapper factory、多余 runtime export、policy/code drift 任一项 fail closed。
- `CASE-A12` 必须与独立 owner test对同一 owner graph得出一致结果，同时继续覆盖原 Atomic/error policy/context boundary；修复旧 source location断言不能减少既有行为案例或 oracle。
- 本任务无 I/O、durable state、receipt、retry、rollback 或 reconciliation；crash 后从 source bytes 重跑。

## 7. 验收

### 7.1 Exact cases

1. AST 检查 4 type + 1 factory implementation只在 kernel owner，Host 只 named re-export，clock 只同层 import。
2. kernel/Host 两路 exports exact set；factory value identity 同一，无 default/barrel/public package export。
3. 全 code/policy/context matrix、invalid code/context fallback、descriptor/freeze/redaction 与 accepted tests 同时通过。
4. Atomic amendment suite 的 `CASE-A12` 同时断言 Kernel local factory唯一、Host local runtime declaration为零、Host exact compatibility value re-export/runtime export仍存在；`CASE-A01～A11` 和所有 Atomic/error policy/context oracle不变。
5. existing handshake/Atomic amendment/Clock suites 全部重跑，四 suite `46/46`，证明 compatibility 与同层 consumer零回归。
6. strict NodeNext TS 包含五 allowlist source/test及两个 read-only regression tests；lock/node_modules zero drift。

### 7.2 Exact validation

`cwd=/Users/yijunwang/code/prologue`，timeout `180s`，expected exit `0`，env `CI=1 NO_COLOR=1`。

```json
[
  ["node",["node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/runtime-error-owner.test.ts","packages/sdk/test/item-02/handshake.test.ts","packages/sdk/test/item-02/atomic-contract-amendment.test.ts","packages/sdk/test/item-02/clock-validation.test.ts"]],
  ["node",["node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/kernel/runtime-error.ts","packages/sdk/src/kernel/clock.ts","packages/sdk/src/host/errors.ts","packages/sdk/test/item-02/runtime-error-owner.test.ts","packages/sdk/test/item-02/handshake.test.ts","packages/sdk/test/item-02/atomic-contract-amendment.test.ts","packages/sdk/test/item-02/clock-validation.test.ts"]],
  ["git",["diff","--check","--","packages/sdk/src/kernel/runtime-error.ts","packages/sdk/src/kernel/clock.ts","packages/sdk/src/host/errors.ts","packages/sdk/test/item-02/runtime-error-owner.test.ts","packages/sdk/test/item-02/atomic-contract-amendment.test.ts"]]
]
```

wrapper 必须在前后 snapshot `pnpm-lock.yaml` + `node_modules` path/type/mode/uid/gid/size/mtime/ctime/birthtime/symlink target/file digest/entry count；漂移则 `VALIDATION_WRITE_DETECTED`。禁止 package manager/install/cache/coverage/snapshot update/repo-local scratch。

### 7.3 Exact write allowlist

1. `packages/sdk/src/kernel/runtime-error.ts` — revision 1 candidate；本 revision read-only，最终整组 review owner
2. `packages/sdk/src/kernel/clock.ts` — revision 1 candidate；本 revision read-only，最终整组 review owner
3. `packages/sdk/src/host/errors.ts` — revision 1 candidate；本 revision read-only，最终整组 review owner
4. `packages/sdk/test/item-02/runtime-error-owner.test.ts` — revision 1 candidate；本 revision read-only，最终整组 review owner
5. `packages/sdk/test/item-02/atomic-contract-amendment.test.ts` — 只允许 §4.2 的 `CASE-A12` owner/runtime-export静态断言及最小 source-read support

第五个文件中 `CASE-A01～A11`、fixture/type/codec/receipt/error helpers 与 `CASE-A12` 非 owner-location assertions全部 deny。其他 source/test/package/lock/API report/generated/artifact/evidence/cache 全部 deny。

## 8. 失败与恢复

- preimage/source pin任一不符：零写入，回报 exact path/digest。
- 四个 revision 1 candidate + 第五个定点 test patch可作为一组 reviewable candidate，但不得被后继引用；只有整组 validation + Sol review 后才 accepted。
- 不能为通过删 code/policy/context case、改 error shape、增 scanner exemption、改 package surface 或批量迁移 consumer。
- 若 `CASE-A12` 只能通过恢复 Host local implementation、放宽唯一 owner、删除 Atomic/error assertion或修改其他 case，停止并回审；不得把已知 `45/46` 伪报为通过。
- 若 exact compatibility 无法维持，停止并进入 ITEM-02 contract review；不自行升 major。

## 9. 开工顺序

1. 核对页首前置、八个 exact input SHA与 scoped status；不回滚共享工作树。
2. 保持四个 revision 1 candidate bytes不变，只按 §4.2 定点修订第五个 test；若生产 candidate需要再改则停止回审。
3. 复核全仓同名 owner source assertion；若发现第二个 active stale gate则停止并报告，不能越 allowlist顺手修改。
4. 运行 §7.2 exact wrapper、scoped diff/whitespace 与 zero-drift；失败按 §8。
5. Sol XHigh 验收后回填五个 output SHA；再由设计 owner将 `WO-ITEM-04-002-A` 的 accepted upstream source pins填实并把 execution转 `ready`。
6. handoff只报五文件SHA、四 suite `46/46`、Vitest/tsc/zero-drift与 unresolved；不创建 evidence/artifact。

### 9.1 Accepted handoff（2026-08-10）

Sol XHigh 独立复审结论为 `ACCEPT`，blocker/P1/P2均为0，`unresolved=[]`：

| Accepted output | SHA-256 | Accepted fact |
|---|---|---|
| `packages/sdk/src/kernel/runtime-error.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | 4 types + 1 factory 唯一 declaration/implementation owner |
| `packages/sdk/src/kernel/clock.ts` | `417b02a9475f4c6e414a82547d46e6f6a9a8b81c9e9474b4af0af93ea188e545` | error factory同层import；零Host runtime edge |
| `packages/sdk/src/host/errors.ts` | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` | compatibility-only named value/type re-export；与Kernel factory `Object.is===true` |
| `packages/sdk/test/item-02/runtime-error-owner.test.ts` | `0a47712ccd9bb1fddda84bbba747729bf10a0c7867fa08d7ad90e4cebaeed94e` | 独立owner/runtime identity/policy/context/descriptor oracle |
| `packages/sdk/test/item-02/atomic-contract-amendment.test.ts` | `d704077b17d9157a882998dd01421ed578552264daf620a5b7d49b5d7c7660cf` | 只同步CASE-A12 owner断言；逆转允许hunk后逐字还原accepted predecessor |

Exact Vitest为4 files / 46/46；strict NodeNext TypeScript、scoped diff-check与zero-drift均通过。Zero-drift snapshot为1433 entries，reviewer验证前后digest相同；34个error code、policy/context/fresh frozen descriptors与CASE-A01～A11均无漂移。
