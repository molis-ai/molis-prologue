# WO-ITEM-13-010 — AuthorizedRoot canonical input parser owner correction

> 本页是ACT-ITEM-13-001的最小source-owner与descriptor-safe grammar correction：把四个Port input的canonical grammar从Tauri adapter私有实现上提为neutral owner，并有意移除旧Tauri的`input.length` property get；public schema/error/authority/wire/output/state保持不变，但不再声称全部Tauri input behavior不变。

| 字段 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 已完成前置 | WO-ITEM-13-001 `done/accepted`；shared Host writer已退出 |
| 迁移分类 | `借鉴 + 全新实现`：Adeptify只有Tauri-local `Object.keys`/ref decode与native path canonicalization，没有descriptor-safe neutral parser；不复制源码，vendor-in `0` |

## 1. 功能与目标

交付AuthorizedRoot四个input的唯一Host-neutral parser owner。Tauri、MemoryHost与未来Mock面对同一个unknown JS value时，必须对“是否为合法request/reauthorize/inspect/revoke input”得到相同结论；各消费者只负责把`undefined`映射为本层既有error并继续既有lifecycle/capability顺序。

同时冻结一项有意的input parser安全语义修正：旧Tauri array validator通过`input.length`做property get；新owner只能读取own descriptors。只要Array Proxy的own prototype、keys、data descriptors与canonical values合法，即使其`get` trap会throw也必须accepted且trap count=`0`。这不是全部Tauri input behavior等价搬迁；保持不变的是public schema、稳定错误与precedence、authority、wire、output、state machine和package/API surface。

这解除WO-ITEM-02-009的owner blocker：MemoryHost不再需要复制Tauri的descriptor/value grammar，也不需要导入Tauri Port/decoder/bridge。ITEM-02 owner仍须把WO-009 revision 2中的“source-local validation”改为“消费ITEM-13四parser seam”；该docs同步不属于本WO产品allowlist。

## 2. 必要背景与系统边界

CTR-ITEM-13-001与WO-001已冻结input type、canonical capability tuple、idempotency、revision与invalid-before-authority行为，但当前runtime的input入口只存在于`packages/sdk/src/host/tauri/authorized-root.ts`的private `copyRequestInput/copyInspectInput/copyRevokeInput`，并借用同文件也服务output/wire的`readExact/readExactArray` helpers；Port文件只有types。若MemoryHost按WO-009 r2再写source-local validator，同一Port grammar会出现两个JS owner并产生accessor、array、revision或error precedence漂移。

本WO纠正owner、Tauri消费方式与上述descriptor-safe Array Proxy语义。不改input/output schema、`AuthorizedRootPort` type、Root error code/policy、authority边界、wire/output decoder、bridge/adapter、Rust second validation、chooser、grant/idempotency state machine、ACL/capability、public/package export、API Report或MemoryHost source。除明确移除旧`input.length` property get外，不扩大input grammar。

Readiness依赖已稳定：WO-ITEM-13-001已`done/accepted`，shared Host writer已退出；accepted `validateExactRef`已存在于`packages/sdk/src/kernel/admin/exact-ref.ts`；本WO exact 3-path产品/test allowlist在冻结时无其他writer或现存工作树改动。任一条件变化都先暂停，不以`ready/ready`绕过owner冲突。

## 3. 架构位置与调用链

```text
unknown caller value
→ ITEM-13 neutral parse*InputV1（typed frozen copy | undefined）
→ Tauri consumer：undefined → ROOT_INPUT_INVALID
  → existing authority → bridge/wire → chooser/state
→ MemoryHost consumer（后续WO-009）：undefined → RUNTIME_OPTIONS_INVALID
  → existing lifecycle → capability-missing stub
```

Parser属于agent Port-input grammar，不属于Kernel、Tauri或testing。Kernel仍唯一拥有`ExactRef` grammar；新文件必须用以下相对导入消费accepted validator，并把其Admin error收敛为`undefined`：

```ts
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
```

## 4. 技术逻辑

### 4.1 控制顺序

四个parser按同一closed grammar执行：

1. outer必须为`Object.prototype`、exact own keys，所有required key是enumerable data descriptor；accessor、symbol、missing/extra/non-enumerable、null/custom prototype、throwing `getPrototypeOf`/`ownKeys`/`getOwnPropertyDescriptor`或revoked Proxy → `undefined`，不执行getter。
2. capabilities必须为`Array.prototype`、dense exact numeric enumerable data descriptors与内建own `length` data descriptor；hole、named/symbol extra、accessor index/custom prototype拒绝。长度与index value必须全部来自own descriptors，不得使用`input.length`或`input[index]`等property get；mutable与frozen array都接受。Proxy包裹的Array若own prototype/keys/data descriptors/canonical values均合法，即使`get` trap会throw也必须accepted且trap count=`0`；throwing `getPrototypeOf`/`ownKeys`/`getOwnPropertyDescriptor`与revoked Proxy返回`undefined`。
3. purpose exact；`read-context=["read"]`，workspace仅`["read"] | ["read","write"] | ["read","write","execute"]`。不补默认、不排序、不去重。
4. idempotency exact safe ASCII `1..256` UTF-8 bytes，首字符alphanumeric，后续只`A-Za-z0-9._:@/-`。unpaired surrogate或任何normalize/trim后才合法的值拒绝。
5. `rootRef`调用`validateExactRef(input,"authorized-root")`；catch其任意Admin error并返回`undefined`。revision必须为integer `1..2_147_483_647`，reauthorize/revoke还要求`expectedRevision === rootRef.revision`；mismatch是input invalid，不是state revision conflict。
6. nested ref/capabilities重新复制并freeze，outer再freeze；caller事后mutation不改变结果。透明identity Proxy没有可靠可移植识别，不宣称全部拒绝；被descriptor traversal实际调用的structural trap异常必须fail closed，未被调用的`get` trap不得改变合法性。

Tauri删除旧input-local `copyRequestInput`、`copyInspectInput`、`copyRevokeInput`入口及request/reauthorize/inspect/revoke四条旧调用，四个operation分别先调用对应neutral parser；`undefined`在`getAuthority/getBridge`之前调用既有`inputError(operation)`。不得把source oracle写成禁止通用`readExact`/`readExactArray`或`copy*`：Tauri必须保留authority、`copyRootRef`/`copyCapabilities`/`copyPurpose`、grant/selection/snapshot/revocation output copy、wire/error codec及其private descriptor helpers。

### 4.2 文件与模块边界

产品/test exact allowlist：

1. `packages/sdk/src/agent/ports/authorized-root-input.ts`（create）
2. `packages/sdk/src/host/tauri/authorized-root.ts`（modify；只消费四parser并删除重复input grammar）
3. `packages/sdk/test/item-13/p0/authorized-root-input.test.ts`（create；direct parser oracle）

禁止修改：`authorized-root-port.ts`、既有lifecycle test/fixture、ITEM-02 MemoryHost五文件、public/package/API Report、barrel、bridge/adapter、Rust/Cargo/ACL/manifest、error/wire/state machine、roadmap/product docs、vendor、spec/artifact/evidence/hash。

## 5. Contract

### CTR-ITEM-13-001

本切片实现该Contract的neutral input owner，不新增Contract ID或public API。

`packages/sdk/src/agent/ports/authorized-root-input.ts`只导出：

```ts
parseRequestRootGrantInputV1(input: unknown): RequestRootGrantInputV1 | undefined;
parseReauthorizeRootInputV1(input: unknown): ReauthorizeRootInputV1 | undefined;
parseInspectRootInputV1(input: unknown): InspectRootInputV1 | undefined;
parseRevokeRootInputV1(input: unknown): RevokeRootInputV1 | undefined;
```

四函数pure、sync、throwing-free；返回新建且递归冻结的typed value或exact `undefined`。不得export descriptor helper、generic `(operation,input)` parser、reason/error union；不得读Clock/state/authority/bridge/wire/Host。

**Surface：** internal runtime source `packages/sdk/src/agent/ports/authorized-root-input.ts`的上述四个named function；不是package/public export。type-only消费`authorized-root-port.ts`，value import只允许accepted `../../kernel/admin/exact-ref.js`的`validateExactRef`；无Clock、state、bridge、Host或testing dependency。

**输入 / 输出：** 输入是四种`unknown` caller value，合法shape与字段语义沿用`authorized-root-port.ts`的schema `1` types和CTR-001。合法时输出detached/deep-frozen `RequestRootGrantInputV1 | ReauthorizeRootInputV1 | InspectRootInputV1 | RevokeRootInputV1`；非法时只输出exact `undefined`。

**稳定错误：** parser自身不创建或抛Root/Admin/Runtime error。`validateExactRef`抛出的Admin error与所有实际调用的descriptor/structural Proxy trap均被catch为`undefined`；合法Array Proxy未被调用的throwing `get` trap不改变acceptance。Tauri consumer才映射既有stackless `ROOT_INPUT_INVALID`。

**Mock / 消费方：** 当前真实消费者是`packages/sdk/src/host/tauri/authorized-root.ts`。后续ITEM-02 MemoryHost只能导入同四seam并把`undefined`映射`RUNTIME_OPTIONS_INVALID`；后续ITEM-13 Mock同样消费四parser，可应用自身lifecycle/capability precedence，但不得复制grammar或声称真实Host enforcement。

**版本：** 四函数名、input type与`schemaVersion: 1`共同冻结v1；本WO不改变Host wire、Port、package或API Report版本。

## 6. 行为与边界

- 正向：四个canonical input均返回detached/deep-frozen exact typed copy；普通mutable与frozen caller等价；canonical capabilities Array Proxy即使`get` trap会throw也accepted，且trap count=`0`。
- Closed shape：每个method的missing/extra/symbol/non-enumerable/accessor/null/custom prototype拒绝；getter call count=`0`。
- Proxy：outer或capabilities Array的`getPrototypeOf`/`ownKeys`/`getOwnPropertyDescriptor` trap throwing与revoked Proxy均返回`undefined`且不泄漏cause；合法Array Proxy的throwing `get` trap不得被调用或导致拒绝；不使用Node-only Proxy detection。
- Array：hole、重复/乱序/越权tuple、named/symbol extra、accessor index、custom prototype拒绝；合法tuple caller mutation不影响parsed value。
- String/ref：idempotency 1/256 bytes通过，0/257、首字符非法、unpaired surrogate拒绝；ExactRef extra/accessor/surrogate/id/revision越界拒绝。
- Binding：reauthorize/revoke expected revision mismatch拒绝；inspect无多余revision字段。
- Tauri invalid gate：new direct test对request/reauthorize/inspect/revoke四个operation逐一提供代表性invalid input，每例均断言对应operation的stackless `ROOT_INPUT_INVALID`，并用独立counter证明`getAuthority=0`、`getBridge=0`、对应bridge transport method=`0`。既有valid plain-input lifecycle、wire、output、state与14-case/6-mutant行为不变；不把合法Array Proxy的throwing `get` trap correction误写成旧input behavior不变。
- Source-owner oracle：Tauri source必须存在四个neutral parser import/call，且不存在旧local `function copyRequestInput`、`function copyInspectInput`、`function copyRevokeInput`声明及四个operation的旧copy call。oracle不得禁止或删除仍被authority/output/wire消费的`readExact`、`readExactArray`、`copyRootRef`、`copyCapabilities`、`copyPurpose`、`copyGrant`、`copySelection`、`copySnapshot`、`copyRevocation`、`parseWireError`、`decodeAuthorizedRootTransport`或其他output/wire helpers；MemoryHost不在本WO创建或修改。

安全：不泄漏Proxy/Admin cause、raw value、path或stack；parser不执行accessor，不进行I/O。并发/崩溃/rollback=`N/A`，因为它是pure sync copy；幂等表现是同一合法value每次得到等值但无alias的新冻结copy。非法输入在任何authority或外部副作用前终止。

## 7. 验收

### 7.1 验收案例

本节第6节全部正向、closed-shape、Proxy、array、string/ref、revision binding、Tauri invalid gate与source-owner oracle均必须由new direct test或既有lifecycle test覆盖。new direct test必须显式包含：(a) canonical Array Proxy + throwing `get` trap仍accepted且trap count=`0`；(b) throwing `getPrototypeOf`、`ownKeys`、`getOwnPropertyDescriptor`和revoked Proxy分别返回exact `undefined`；(c) request/reauthorize/inspect/revoke逐operation invalid → 对应`ROOT_INPUT_INVALID`且`getAuthority/getBridge/transport=0`；(d) source oracle只锁定四个input parser的owner切换，不误删output/wire helpers。

### 7.2 必跑 argv

`cwd=/Users/yijunwang/code/prologue`，expected exit `0`：

1. `['node','node_modules/vitest/vitest.mjs','run','--no-cache','packages/sdk/test/item-13/p0/authorized-root-input.test.ts','packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts']`，timeout 180s。
2. `['node','node_modules/typescript/bin/tsc','--noEmit','--pretty','false','--strict','--noUncheckedIndexedAccess','--exactOptionalPropertyTypes','--useUnknownInCatchVariables','--verbatimModuleSyntax','--isolatedModules','--noEmitOnError','--forceConsistentCasingInFileNames','--skipLibCheck','false','--target','ES2024','--module','NodeNext','--moduleResolution','NodeNext','--lib','ES2024,DOM,DOM.Iterable','--types','node,vitest','packages/sdk/src/agent/ports/authorized-root-input.ts','packages/sdk/src/agent/ports/authorized-root-port.ts','packages/sdk/src/host/tauri/authorized-root.ts','packages/sdk/test/item-13/p0/authorized-root-input.test.ts','packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts']`，timeout 240s。
3. `['node','scripts/check-docs.mjs']`，timeout 60s。
4. `['git','diff','--check','--','packages/sdk/src/agent/ports/authorized-root-input.ts','packages/sdk/src/host/tauri/authorized-root.ts','packages/sdk/test/item-13/p0/authorized-root-input.test.ts']`。

### 7.3 Exact scope 与 accepted checkpoint gate

writer在handoff前必须运行target-path status gate（expected exit `0`）：

```sh
git status --porcelain=v1 --untracked-files=all -- packages/sdk/src/agent/ports/authorized-root-input.ts packages/sdk/src/host/tauri/authorized-root.ts packages/sdk/test/item-13/p0/authorized-root-input.test.ts
```

输出中的path set必须exact等于上述3-path allowlist：两个new file为`??`，Tauri file为` M`；缺一或出现其他target status都不得交付。共享脏工作树中的其他路径由main另行归属，不用hash、baseline snapshot或全局状态反推本WO scope。

fresh scoped review `Blocker=0/P1=0`且main接受本WO后，checkpoint只由main执行：先确认index没有其他staged path；再使用`git add -- <exact three paths>`精确暂存，禁止`git add -A`与`git add .`；随后`git diff --cached --name-only`必须exact等于3-path allowlist，并运行`git diff --cached --check`。任一cached path不属于本WO时停止，不reset/unstage/覆盖其他owner改动，由main先处理归属。

### 7.4 Definition of Done

- [x] 四个neutral parser是canonical input grammar唯一JS owner，direct positive/negative/alias gates通过。
- [x] Tauri只消费parser；四operation invalid均为对应`ROOT_INPUT_INVALID`且`getAuthority/getBridge/transport=0`；public schema/error/authority/wire/output/state不变。
- [x] 合法Array Proxy的throwing `get` trap accepted且count=`0`；throwing structural trap与revoked Proxy仍为`undefined`，明确记录这是有意input parser安全语义修正。
- [x] Proxy/accessor/surrogate/array/ExactRef/revision对抗门通过，getter与外部side effect均为0。
- [x] target-path status、main exact staging、cached name-only与cached diff-check gates通过；实际产品/test changed paths exact等于3-path allowlist；无public/package/API/Rust/ITEM-02 source改动。
- [x] 四条direct validation全绿；fresh scoped review `Blocker=0`、`P1=0`。

## 8. 失败与恢复

Parser无I/O、无state、无crash recovery或rollback；任一实际调用的descriptor/structural trap异常收敛为`undefined`，合法Array Proxy的未调用throwing `get` trap按本Contract accepted。若实现必须改变schema、error、authority、wire/output/state、Kernel ExactRef或超出本页已冻结例外接受新的Proxy语义，立即停止并回到Contract review，不在consumer加兼容分支。

完成handoff只报告exact3 diff、四条validation与未决项。ITEM-02 owner随后最小修订WO-009/其Contract投影：允许import这四个neutral seam，同时继续禁止Tauri Port/decoder/bridge；`undefined`只映射`RUNTIME_OPTIONS_INVALID`，不得返回`ROOT_*`。修订accepted前，WO-009保持`incomplete/blocked`。

## 9. 开工顺序

1. 核对页首`ready/ready`、WO-001 `done/accepted`、accepted `validateExactRef` source，以及exact3路径没有其他writer或预存diff；任一不符即停止。preflight与handoff scope均使用第7.3节target-path status，不建立hash/baseline。
2. 先创建neutral parser与direct test，跑第7节focused test和strict typecheck，证明四seam与hostile input contract。
3. 再让Tauri改为消费四parser，删除本地重复input grammar；不触碰output/wire/error/state helpers。
4. 重跑第7节全部四条argv，核对实际产品/test changed paths exact等于allowlist，再交fresh scoped review。
5. Handoff只报告exact3 diff、四条validation、`Blocker/P1`与未决项；不stage、commit、push，也不修改ITEM-02或roadmap状态。
