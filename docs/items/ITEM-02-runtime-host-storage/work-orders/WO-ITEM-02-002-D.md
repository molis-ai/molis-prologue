# WO-ITEM-02-002-D — Shared kernel ref / owner type source amendment

> 这是本 Work Order 的唯一开工入口。它只迁移两个稳定结构类型的 source owner；不改变任何 value grammar、Host Port、wire、package export 或运行时安全能力。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002-D` |
| Design anchor / revision | `shared-kernel-ref-owner-v1` / `2`（revision 1 source migration accepted；revision 2 checkpoint oracle correction ready） |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 唯一 owner | ITEM-02 shared kernel identity owner |
| Contract / Behavior | `CTR-ITEM-02-001`、`CTR-ITEM-02-002`；`BEH-ITEM-02-002/003/011` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A`、`WO-ITEM-02-005-A` 均 `done` |
| 解锁消费者 | `WO-ITEM-04-001-A`；继而 `WO-ITEM-04-002`、`WO-ITEM-01-003` |
| Historical checkpoint correction | **superseded by [`WO-ITEM-02-026`](./WO-ITEM-02-026.md)**。revision 2 原文闭集过期；Function 第二 `ExactRef` 也不是测试-only 能关的 |

## 1. 功能与目标

### 1.1 用户结果

SDK 的 Domain、Application 与 Host 可以共享同一个 exact resource ref / owner-scope TypeScript 结构，而 Domain 不再为了两个无 I/O 的 value facts 依赖 Host 层：

- `packages/sdk/src/kernel/identity.ts` 成为 `ExactRef<K>` 与 `OwnerScope` 的唯一 declaration owner；
- `packages/sdk/src/host/contract.ts` 继续从原 source path type-export这两个名字，现有 Host consumer无需批量迁移；
- 新 Domain consumer直接从 kernel import，不需要 architecture exemption；
- 迁移只影响 type graph，运行时 JS、Host protocol、wire bytes、error、owner validation与 package public surface均不变。

### 1.2 背景

当前两个 alias 只在 `host/contract.ts` 声明。真实 ITEM-04 Domain 因而产生 `session/domain/** → host/contract.ts` 的 type-only dependency；architecture rule 对 type/value edge一视同仁，正确地将其判为越层。把声明复制进 Domain 会产生第二 owner；把 Host 加入 Domain allowlist会永久破坏层级。

`kernel/identity.ts` 已是 `AppIdentity`、`RuntimeIdentity`、owner namespace 与 identity validator 的唯一 shared-kernel source，且只依赖 `kernel/sha256.ts`。`OwnerScope` 属于该 identity vocabulary，`ExactRef<K>` 是跨领域无行为 value identity；把两者共同放入这个现有窄 source不会引入新 registry、I/O、Host runtime edge或循环。

### 1.3 明确非目标

- 不移动 `ClockReading`、Port、receipt、error、manifest、SecureContent 或 storage type。
- 不改变 `ExactRef` ID/revision value grammar；各资源 value validator仍由各领域 owner拥有。
- 不新增 `kernel/ref.ts`、barrel、generic registry、runtime class、validator或第二 declaration。
- 不改 `@prologue/sdk`、任何 public subpath、`packages/sdk/package.json`、API report或 generated entrypoint。
- 不修 ITEM-04 source；它只由后继 `WO-ITEM-04-001-A` 修改。
- 不声称 type location能证明 owner authentication、authorization、CAS、durability或 Host safety。

## 2. 必要背景与系统边界

执行前逐项 SHA-256 核对；这是 amendment 前的 accepted input，不是 amendment 后的 accepted pin。任一漂移均零写入停止，由 ITEM-02 design owner重审。

| Accepted input | 当前 SHA-256 | 只读事实 |
|---|---|---|
| `packages/sdk/src/kernel/identity.ts` | `813462ee1978f1af5e4ee858f40644e539cbec0a195ea5f855a5d02fd29834fc` | shared identity owner；无 Host import |
| `packages/sdk/src/host/contract.ts` | `c4fa48639296381c34334531c7200fa99f0e038203db06d3be52b17cdea5d339` | 当前两个 local alias；现有 Host contract全量 |
| `packages/sdk/test/item-02/identity.test.ts` | `aa047db776ea519a6565d1e43752d4f94c6a4c6a4b0cc8517ae78d586e6158a1` | existing identity runtime behavior regression |
| `packages/sdk/test/item-02/handshake.test.ts` | `bc51c2fb9792d4f8e071f330ed9707a9b28c4e351cc332a9cc315d919243c4ca` | existing Host type consumers compile/runtime regression；只读 |
| root `package.json` | `f370a52b108dc387379230444e9da3382257d4958c9c493c0eb336fa5e8208da` | TypeScript `5.9.3`、Vitest `4.1.10` exact |

实现验收后 reviewer 必须记录 `identity.ts`、`host/contract.ts`、新 fixture与新 test 的实际 SHA-256；后继只能消费该 accepted result，不得继续使用上表 amendment 前 digest，也不得以“latest”选择 source。

### 2.1 Accepted post-amendment handoff

Sol XHigh 独立复审已接受以下唯一字节集；后继必须逐项精确核对：

| Accepted output | SHA-256 |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` |
| `packages/sdk/src/host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` |
| `packages/sdk/test/fixtures/item-02/shared-kernel-type-owner-v1.json` | `c50308523da7cc7df71d2146a26c8b336bff80491814c2781c3a3bf0d647a9c0` |
| `packages/sdk/test/item-02/shared-kernel-type-owner.test.ts` | `2060c41870b90cd1376bcb934a69406de501bdbe4cb5f51df9cf679a7130a2e4` |

独立验收结果：direct Vitest `3/3`、direct ES2024 NodeNext strict tsc、scoped diff check和 zero-drift wrapper全部通过；zero-drift为 `1433` entries，digest `e8154dbbbb77bc02593720b53d41fb27735f774f6a9e0b351620f0cc55b45d15`。

## 3. 架构位置与调用链

唯一 source/type chain：

```text
packages/sdk/src/kernel/identity.ts
  ├─ declares/exports ExactRef<K>                 # sole declaration
  ├─ declares/exports OwnerScope                  # sole declaration
  ├─ existing identity runtime exports            # semantic-equivalent
  ├─ host/contract.ts import type + export type    # compatibility path only
  └─ domain/application consumers import type      # architecture-approved
```

本任务没有 runtime call、state、I/O、commit、cancel、timeout或 recovery。TypeScript 擦除两个 alias 与 type-only re-export；compiled runtime graph不得新增 `identity.ts ↔ host/contract.ts` cycle。

## 4. 技术逻辑

### 4.1 唯一 exact declarations

在 `packages/sdk/src/kernel/identity.ts` 的现有 imports之后、identity interfaces之前 source-export恰好：

```ts
export type ExactRef<K extends string> = Readonly<{
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}>;

export type OwnerScope = Readonly<{
  readonly appId: string;
  readonly ownerSubjectId: string;
}>;
```

字段名、generic bound、`Readonly`、readonly modifier与primitive type全部 exact。不得改成 interface/class/branded/opaque type，不得增加 optional field、validator、constructor、default或 runtime symbol。

### 4.2 Host compatibility re-export

`packages/sdk/src/host/contract.ts` 删除两个 local declarations，并将现有 identity type import改为：

```ts
import type {
  AppIdentity,
  ExactRef,
  OwnerScope,
} from "../kernel/identity.js";

export type { ExactRef, OwnerScope } from "../kernel/identity.js";
```

- `AppIdentity` 只 import、不由 Host新增 re-export；其原有 surface不变。
- `ExactRef` / `OwnerScope` 在该文件内部继续引用 imported type，同时从原 source path兼容 type-export。
- 必须使用 NodeNext `.js` specifier；禁止 runtime import/export、barrel或 deep alias。
- 其余 `host/contract.ts` declarations与顺序 byte-for-byte semantic-equivalent；尤其 Port、receipt、error、Clock、SecureContent、Host protocol不变。

上述code block与“exact”在revision 1只冻结identity compatibility edge，不是对`host/contract.ts`未来全部ImportDeclaration数量的永久限制。后续accepted WO-ITEM-13-001与WO-ITEM-12-008已分别增加`AuthorizedRootPort`、`PolicyReceiptPort`的separate type-only imports与`PrologueHost` readonly composition；它们不改变本节identity import/re-export，也不取得`ExactRef`/`OwnerScope` owner。

### 4.3 单一 owner oracle

new contract test必须用 installed TypeScript `5.9.3` compiler API读取 `packages/sdk/src/**/*.ts` 的 regular files并检查 AST：

1. 名为 `ExactRef` / `OwnerScope` 的 `type alias | interface | class | enum` declaration各恰好一次，且都在 `kernel/identity.ts`。
2. 两个 declarations 与 §4.1 AST shape exact；不存在 declaration merging或 value-space同名 binding。
3. `host/contract.ts` 有恰好一条identity type-only named import与恰好一条identity type-only named re-export；其余imports必须全部type-only且exact匹配已accepted topology闭集。无local declaration、runtime import/re-export、任意specifier或Host-owned Port shadow。
4. `identity.ts` 不 import `host/**`、`storage/**`、`session/**`、adapter/provider；现有唯一 production import仍是 `./sha256.js`。
5. transpile before/after semantic oracle证明新增 nodes不发出 runtime statement；Host module runtime export set不因本任务增加。
6. compile-time assignments证明从 kernel与Host compatibility path取得的两份 type双向 assignable；invalid kind/id/revision/owner field type按 `@ts-expect-error` exact fail。

测试不得用 regex/substring作为唯一 declaration oracle，不得修改 production source来暴露 test helper。

### 4.4 状态、失败与恢复

- amendment是两文件同步 source migration；在 implementation diff未完整且 focused checks未通过前，不得把任一后继标 ready。
- compile/test failure不允许留下“kernel declaration + Host local declaration”或“Host删除 declaration但未 re-export”的 accepted state。
- crash没有 durable product state；reviewer只接受完整 patch + validation。重新执行从 current bytes重新 AST 校验，不使用 Map/cache/mtime。
- 两个并发 Runtime/importer只是 type consumer；没有 runtime lock或 race。source merge冲突由 Git/review处理，不通过 last-writer-wins。
- 后继若需要改变 alias shape，必须回到 ITEM-02 Contract；不得在 consumer shadow declaration。

## 5. Contract

### CTR-ITEM-02-001

Shared identity value types：

- **Surface：** internal source `kernel/identity.ts`唯一声明 `ExactRef<K>` / `OwnerScope`；`host/contract.ts`只兼容 type re-export。无新增 package entrypoint/runtime export。
- **输入 / 输出：** compile-time closed structural facts；无 runtime input/output、normalization或 validation。value validation仍由 Runtime/Port/各领域现有 owner执行。
- **稳定错误：** 无新增错误。invalid runtime value不得因 TypeScript alias通过；现有 validator/error mapping不变。
- **Mock / 消费方：** AST/compile fixture为 oracle；Host contracts与 ITEM-04 Domain是直接 consumer；Mock不得据此声明 Host identity、安全或 persistence。
- **版本：** fixture schema `SharedKernelTypeOwnerFixture/1`；type fields/generic/source path/compatibility export变化需 ITEM-02 Contract review。

### CTR-ITEM-02-002

Host compatibility：

- **Surface：** `host/contract.ts` exact identity type-only named import + named re-export；其他imports只允许Contract登记的accepted Port type-only composition闭集。无 local declaration、runtime export、Port shadow/re-export或 public package metadata变化。
- **输入 / 输出：** existing consumer source从原 Host module specifier取得与kernel declaration双向assignable的两个 types；new Domain consumer直接从kernel import。
- **稳定错误：** 无 runtime error；duplicate/local/value export、kernel反向依赖或compatibility compile失败使 focused validation fail closed。
- **Mock / 消费方：** independent TypeScript AST/transpile/compile oracle；现有 Host Port source与 ITEM-04 amendment是消费者。
- **版本：** Host protocol/Port version不变；compatibility path或type-only emission语义变化需 `CTR-ITEM-02-002` review。

## 6. 行为与边界

- same source bytes重复 typecheck / AST scan得到同一结论；没有 I/O side effect、receipt、idempotency ledger或 recovery claim。
- malformed/duplicate/wrong-source declaration、value export、Host local shadow、kernel反向依赖、unexpected public metadata任一项 fail closed。
- current Host consumers必须不改 source即可通过 strict tsc；否则 compatibility Contract未满足。
- `OwnerScope` 仍只允许 `appId` / `ownerSubjectId`；TypeScript alias不替代 Runtime-derived owner validation。
- `ExactRef` 仍只有 `kind/id/revision`结构；本任务不允许任何 ID或revision value进入 error/log/fixture secret。
- fixture只含 source paths、symbol names、field/type spellings和 expected relation；不得含 owner value、真实 ref、absolute path或 source body。

## 7. 验收

### 7.1 Fixture `FX-ITEM-02-012` closed schema

新建 `packages/sdk/test/fixtures/item-02/shared-kernel-type-owner-v1.json`，UTF-8、LF、final LF、无 BOM/CR/NUL。top-level exact key order：

```json
{
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-02-012",
  "sourceOwner": "packages/sdk/src/kernel/identity.ts",
  "compatibilitySource": "packages/sdk/src/host/contract.ts",
  "symbols": [],
  "forbiddenDependencyPrefixes": []
}
```

- `symbols` 恰好两 row，按 name code-unit升序；row exact `{name,kind,genericParameter,fields,compatibilityExport}`。
- `ExactRef` row：`kind="type-alias"`、`genericParameter="K extends string"`、fields恰好 `kind:K/id:string/revision:number`；每 field closed `{name,type,readonly,optional}`。
- `OwnerScope` row：genericParameter=`null`、fields恰好 `appId:string/ownerSubjectId:string`。
- `compatibilityExport=true` 只表示 Host type re-export，不表示第二 owner。
- forbidden prefixes exact `../host/`、`../storage/`、`../session/`、`../adapters/`；fixture parser拒绝extra/missing/duplicate/wrong order/type。

### 7.2 正向、负向与边界 cases

- 正向：两个 kernel imports、两个 Host compatibility imports、current Host exact identity import/re-export、accepted `AuthorizedRootPort`/`PolicyReceiptPort` separate type-only imports与现有 Host Port declarations strict compile；runtime transpile不增加 export。
- 负向：fixture-root synthetic source分别放置 duplicate alias/interface/class/enum、Host local alias、runtime re-export、wrong field/optional/generic、kernel→Host import，均 exact fail。
- 边界：只出现 type reference不算 declaration；同名 property/string/comment不误报；CR/BOM/malformed TS/parse diagnostic fail closed。
- 恢复：中断后从 source bytes重跑；不接受 partial migration。两次与并发 test run输出等价且无 shared cache。
- 安全：扫描输出仅相对 path/symbol/reason；无 source line、absolute path、owner/ref value、raw error/stack。

### 7.3 Exact write allowlist

唯一允许修改4个文件：

1. `packages/sdk/src/kernel/identity.ts`
2. `packages/sdk/src/host/contract.ts`
3. `packages/sdk/test/fixtures/item-02/shared-kernel-type-owner-v1.json`（new）
4. `packages/sdk/test/item-02/shared-kernel-type-owner.test.ts`（new）

禁止其他 `packages/**`、全部 `crates/**`、package/lock/API report/docs、generated/cache/artifact/evidence与 `node_modules/**`。测试临时文件只能放 OS `mkdtemp`并 finally清理。

### 7.4 Exact validation argv

`cwd=/Users/yijunwang/code/prologue`、network off、timeout `180s`、expected exit `0`；所有 child env显式 `CI=1`、`NO_COLOR=1`。禁止 `corepack/pnpm/npm/npx/yarn/bun`、install/update、coverage、snapshot update与 repo-local scratch。

```text
["node","--version"] => "v24.14.0"
["node","node_modules/vitest/vitest.mjs","--version"] => "vitest/4.1.10 ..."
["node","node_modules/typescript/bin/tsc","--version"] => "Version 5.9.3"

["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-02/shared-kernel-type-owner.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest",
 "packages/sdk/src/kernel/identity.ts",
 "packages/sdk/src/host/contract.ts",
 "packages/sdk/test/item-02/shared-kernel-type-owner.test.ts"]

["git","diff","--check","--",<exact four allowlist paths>]
["git","status","--short","--",<exact four allowlist paths>]
```

Vitest与tsc必须放在同一个只读 zero-drift wrapper中顺序 spawn。wrapper前后递归 snapshot `pnpm-lock.yaml`与`node_modules/**`的relative path/type/mode/uid/gid/size/mtime/ctime/birthtime/symlink target/file SHA-256与entry count；任一 drift失败。wrapper仅在OS temp保存内存中无法持久的测试文件，不创建 evidence。

### 7.5 Definition of Done

- [ ] `identity.ts` 是两个 alias唯一 declaration owner；`host/contract.ts`只 import/re-export type。
- [ ] exact shapes、compatibility compile、zero runtime export/cycle与全 production declaration scan通过。
- [ ] existing identity/Host behavior semantic-equivalent；无 public/package/API/protocol/error变化。
- [ ] FX02-012 closed oracle、正负/边界/恢复/安全 cases全部通过。
- [ ] direct Vitest `--no-cache`、direct ES2024 strict tsc与zero-drift/scoped whitespace全部 exit 0。
- [ ] reviewer记录四个 accepted post-amendment SHA；unresolved exact `[]`后才把本 WO 标 `done`并解锁 WO04-001-A。

## 8. 失败与恢复

- accepted input SHA、tool version、type shape或allowlist发生漂移：零写入并回到 ITEM-02 design owner。
- 需要第三 production file、barrel/public export、runtime validator、Host protocol或 consumer exception：停止，不扩 scope。
- test/compile失败时修正四文件内 source/oracle；不得复制 declaration、放宽 AST断言、跳过 current Host consumer或运行 package manager。
- partial patch不具备兼容保证；只有完整 validation后的 Git diff可 accepted。清理只限本 WO new fixture/test，禁止 reset/clean/stash用户工作树。

## 9. 开工顺序

1. 核对页首状态/前置与 §2 SHA；记录四 path pre-run scoped status。
2. 先写 FX02-012 和 independent AST/compile/runtime-erasure oracle。
3. 将 exact aliases移入 `identity.ts`，再把 Host local declarations改为 type import/re-export；不碰其他 declarations。
4. 在 exact CI/NO_COLOR zero-drift wrapper中跑 direct Vitest、direct strict tsc、scoped whitespace/status。
5. reviewer记录 post-amendment SHA、确认 unresolved `[]`，标 `done`；向 WO04-001-A交付 exact source paths、shapes与 digests，不创建额外结果目录。

## 10. Historical integration checkpoint P1 oracle correction（2026-08-14）

### 10.1 Root cause 与 owner 裁决

revision 1的CASE-02把当时`host/contract.ts`的机械快照实现为`imports.length === 1`。后续两条accepted topology delegation合法改变了Host composition：WO-ITEM-02-008-A/WO-ITEM-13-001加入`AuthorizedRootPort`，WO-ITEM-02-008-B/WO-ITEM-12-008加入`PolicyReceiptPort`；current三个ImportDeclaration全部type-only，而identity names仍只从`kernel/identity.ts`进入，唯一type re-export也未变。失败因此是旧oracle越权锁住整个Host topology，不是第二`ExactRef` owner。

裁决是不迁移两个Port declaration owner。把它们搬入`host/contract.ts`会违反accepted ITEM-12/13 owner与“Host只compose、不shadow”，并制造第二Port source。CASE-02 revision 2必须改为：

1. identity import恰好一条，specifier=`../kernel/identity.js`，clause type-only、无default/alias，named bindings exact ordered `AppIdentity, ExactRef, OwnerScope`；
2. identity export恰好一条，specifier同上，declaration type-only，named bindings exact ordered `ExactRef, OwnerScope`；
3. 其余imports全部为type-only、无default/alias/duplicate，并exact等于current accepted topology闭集：`../agent/ports/authorized-root-port.js#AuthorizedRootPort`、`../policy/ports/policy-receipt-port.js#PolicyReceiptPort`；
4. 继续拒绝local/duplicate/value-space `ExactRef`或`OwnerScope`、任何runtime import/export、任意额外specifier/binding与`kernel/identity.ts → host/**`反向边。CASE-02不重复解释root/receipt行为；它们仍由ITEM-13/12 focused topology gates拥有。

这是owner oracle scope correction与accepted Contract投影，不改变public、Port、Host protocol/wire、runtime、capability/command/ACL或fixture schema。

### 10.2 Exact correction allowlist

产品write allowlist：empty。唯一test write path：

```text
packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
```

`packages/sdk/src/host/contract.ts`、两个Port source、`kernel/identity.ts`、`FX-ITEM-02-012`、其他tests、package/API report、Rust与docs以外source全部deny。新topology若需第四import，必须先由ITEM-02 Contract与对应owner delegation显式扩闭集，不能放宽为任意type-only import。

### 10.3 Direct correction gates

全部`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、expected exit`0`：

1. Focused owner：`node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/shared-kernel-type-owner.test.ts`；CASE-02须在current三条type-only imports上通过，并保持duplicate/local/runtime/kernel-reverse negative mutants。
2. Accepted topology regression：`node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts packages/sdk/test/item-12/p0/policy-receipt.test.ts`；root/receipt Port composition与23/8 adapter surface不回退。
3. Strict：沿用§7.4 exact ES2024 NodeNext argv，并额外包含`packages/sdk/src/agent/ports/authorized-root-port.ts`、`packages/sdk/src/policy/ports/policy-receipt-port.ts`；diagnostic 0。
4. Architecture：`node scripts/check-architecture.mjs --verify-only`；scanner与fixture不改、无exemption。
5. Scoped：`git diff --check -- packages/sdk/test/item-02/shared-kernel-type-owner.test.ts`，且scoped diff只改变`assertHostCompatibility`及其必要test-local accepted-import constants/assertions。

### 10.4 Correction DoD / handoff

- [ ] `ExactRef<K>` / `OwnerScope`仍各自只在`kernel/identity.ts`声明，Host compatibility import/re-export exact且runtime emission 0。
- [ ] current两个accepted Port imports均type-only、exact闭集、各自owner不变；任意第四import、value import、alias、duplicate或unknown binding fail closed。
- [ ] focused、topology regression、strict、architecture与scoped gates全部通过；fixture/product/runtime diff为0。
- [ ] fresh scoped review Blocker/P1=0后，才可把revision 2 correction标accepted并创建historical product integration checkpoint。
