# WO-ITEM-04-001-A — Session Domain shared-kernel source conformance amendment

> 这是 ITEM-04 Domain 的有界 source-conformance amendment。它只移除两份 Domain source 的 Host type edge并收窄 key-destruction fact；Host receipt到 Domain proof 的编排由后继 WO-ITEM-04-002 唯一实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-001-A` |
| Design anchor / revision | `session-domain-kernel-conformance-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-04 Session Domain |
| Contract / Behavior | `CTR-ITEM-04-001`、`CTR-ITEM-04-002`；`BEH-ITEM-04-002/010/022` |
| 已完成前置 | `WO-ITEM-04-003-A`、`WO-ITEM-04-001`、`WO-ITEM-02-002-D` 均 `done` |
| 解锁消费者 | `WO-ITEM-04-002`、`WO-ITEM-01-003` |

## 1. 功能与目标

### 1.1 用户结果

Session 与 Operation pure Domain 只依赖 architecture-approved shared kernel：

- `operation-ref.ts` 的 `ExactRef` 直接来自 `kernel/identity.ts`；
- `session.ts` 的 `RuntimeIdentity`、`ExactRef`、`OwnerScope` 来自同一 kernel source；
- Session Domain不再看到 `SecureContentDestroyReceipt`、Host cleanup状态或 Host idempotency字段；
- encrypted purge只接受一个窄、Domain-owned、可验证的 `SessionKeyDestructionProof`；
- Application收到 accepted Host receipt后才投影该 proof，未证明 destruction 时 Domain保持 `purging`并返回 `PURGE_UNCERTAIN`。

这样 architecture scanner无需 type-only例外；generic ref只有 ITEM-02 shared kernel一个 declaration owner，Session状态机和 key-first purge仍只由 ITEM-04拥有。

### 1.2 背景

当前 source 的两个真实越层边是：

```text
session/domain/operation-ref.ts → ../../host/contract.js  (ExactRef type)
session/domain/session.ts       → ../../host/contract.js  (ExactRef, OwnerScope,
                                                            SecureContentDestroyReceipt types)
```

前两个结构事实由 `WO-ITEM-02-002-D` 移到 `kernel/identity.ts`。`SecureContentDestroyReceipt` 则是 Host Port receipt：它还包含 `cleanup` 与 Host operation `idempotencyKey`，这些不是 pure Session transition的领域事实。Domain只需要证明 exact key ref已发生 revision+1 destruction。

### 1.3 明确非目标

- 不实现 `SessionApplicationService`、repository、Clock、CAS、Host call、idempotency或 recovery row；它们仍归 WO-ITEM-04-002。
- 不修改 ITEM-02 source、Host receipt或 SecureContent behavior；不新增第二 generic ref/owner declaration。
- 不改变 Operation ref grammar、Session states、revision、owner binding、metadata defaults或其他 transition。
- 不修改 accepted `session-lifecycle-v1.json` / `operation-ref-v1.json`；新增独立 amendment fixture。
- 不新增 public package export/API report；`SessionKeyDestructionProof` 当前为 internal Domain source fact。
- 不把 Domain proof描述为 Keychain、AEAD、Host authentication、durability或 OS cleanup evidence。

## 2. 必要背景与系统边界

### 2.1 精确解锁条件

执行前必须同时成立：

1. `WO-ITEM-02-002-D` 已 `done`，其 reviewer记录的 post-amendment SHA可核对；
2. `kernel/identity.ts`唯一声明 §4.1 的 `ExactRef<K>` / `OwnerScope`，`host/contract.ts`仅兼容 type re-export；
3. 下列 ITEM-04 current inputs仍与 amendment 前 accepted bytes一致。

| Current accepted input | SHA-256 | 本任务消费事实 |
|---|---|---|
| `packages/sdk/src/session/domain/session.ts` | `91395259741ce8163d1f810e9c4951816d1e9ddfdc36d3feaf11f58d2daa3aa4` | current pure core与 Host receipt coupling |
| `packages/sdk/src/session/domain/operation-ref.ts` | `6df8afcebe0a0d46cf3479bca3d23f65c561a19989e6663492b6634de8624d34` | current exact validator与 Host type import |
| `packages/sdk/test/item-04/session-domain.test.ts` | `7cc79e3d50d2b5a36e1389959fd37b6ce1368a23a9edf5f3b751f376d95189a1` | accepted Session state/descriptor oracle |
| `packages/sdk/test/item-04/operation-ref.test.ts` | `6aad794da3f71343a016b42f2c9d110c2e4effdbfb07a162cdc73af225ff8f2a` | accepted Operation ref oracle |
| `packages/sdk/src/kernel/identity.ts` | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` | accepted shared `ExactRef<K>` / `OwnerScope`唯一 declaration owner |
| `packages/sdk/src/host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | compatibility type re-export；本任务只读并证明 Domain不再依赖它 |

上述两个 ITEM-02 SHA来自 WO02-002-D 的 Sol XHigh accepted handoff；missing、旧 SHA或“latest” lookup均 `precondition_failed`、零写入。

### 2.2 安全边界

```text
SecureContentHostPort.destroy                     [ITEM-02 Host receipt owner]
→ SessionApplicationService verifies relation     [WO-ITEM-04-002]
→ copies only {ref,keyDestroyed:true}              [Domain proof projection]
→ transitionSessionCore                           [this Domain contract]
→ purged proposal or PURGE_UNCERTAIN               [no I/O / not a commit]
```

Domain绝不接收原始 Host receipt、cleanup、Host idempotency flag、secret/key bytes、token、backend error或 transport claim。Application不得用 `as` cast、boolean default、current Session state或 exception猜 destruction。

## 3. 架构位置与调用链

### 3.1 Source dependency graph

```text
kernel/identity.ts                    [ITEM-02 unique ExactRef/OwnerScope owner]
  ├─ session/domain/operation-ref.ts  [ITEM-04 value validator]
  └─ session/domain/session.ts        [ITEM-04 Session state machine]

host/contract.ts                      [ITEM-02 Host Port/receipt owner]
  └─ session/application/session-service.ts [future WO04-002 only]
       └─ SessionKeyDestructionProof  [maps narrow fact into Domain]
```

允许 Domain production imports exact：

```text
session/domain/operation-ref.ts → ../../kernel/identity.js (type-only ExactRef)
session/domain/session.ts       → ../../kernel/identity.js (runtime identity helpers +
                                                          RuntimeIdentity/ExactRef/OwnerScope types)
session/domain/session.ts       → ../../kernel/sha256.js   (existing sha256Digest)
```

`packages/sdk/src/session/domain/**` 不得 import path含 `/host/`、`/storage/`、`/adapters/`、`/providers/`、`/ports/`或`/application/`。

## 4. 技术逻辑

### 4.1 Exact Domain API amendment

`session.ts` 保持现有 exports，唯一结构变化是增加以下 source export并替换 `SessionKeyDisposition` destroyed branch：

```ts
export interface SessionKeyDestructionProof {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: true;
}

export type SessionKeyDisposition =
  | Readonly<{ readonly kind: "not-required" }>
  | Readonly<{
      readonly kind: "destroyed";
      readonly proof: SessionKeyDestructionProof;
    }>
  | Readonly<{ readonly kind: "unknown" }>;
```

不得保留 `receipt` property、`SecureContentDestroyReceipt` import/type、cleanup/idempotency/receiptDigest/token字段，也不得把 proof改为裸 boolean或 caller assertion。

`SessionKeyDestructionProof` 是 Session transition input fact，不是 public mutation receipt。它不从 package surface export，不可存作第二 Host receipt truth；repository command row仍可在 Application/Port层持有 accepted Host receipt用于 crash recovery。

### 4.2 Closed proof validation

在现有 `transitionSessionCore` descriptor-first validation中，destroyed branch exact：

1. disposition own enumerable data keys恰好 `kind,proof`；proof prototype exact `Object.prototype`，own enumerable data keys恰好 `ref,keyDestroyed`；拒绝 missing/extra/symbol/inherited/accessor/class/array/Proxy/explicit undefined。
2. `keyDestroyed` 必须 primitive literal `true`；`false`、truthy、boxed boolean与 coercion均不是 proof。
3. `ref` 复用现有 closed ExactRef value parser：kind exact `secure-content`、safe ASCII ID、revision `1..2147483647`、拒绝 `-0`。
4. current encrypted purging record必须有 key ref；proof ref的 `kind/id` 与 current key ref exact相等，proof revision exact `current.revision + 1`且不溢出。
5. 满足后 transition到 `purged`、Session revision +1并清除 `keyScopeRef`。proof不得保存在 resulting `SessionCoreRecord`。
6. well-shaped但 `keyDestroyed!==true`、ref relation不证明 destruction或 disposition `unknown` 返回 `PURGE_UNCERTAIN`；malformed shape/value仍按既有 precedence返回 `SESSION_INVALID`。

现有 owner/revision/time/state precedence与所有非 finish-purge transition保持不变。

### 4.3 Application projection（后继 mandatory consumer）

本 WO 不创建 application file；它为 WO-ITEM-04-002 冻结唯一 mapping：

```ts
function toSessionKeyDisposition(
  currentKeyRef: ExactRef<"secure-content">,
  receipt: SecureContentDestroyReceipt,
): SessionKeyDisposition {
  if (
    receipt.keyDestroyed !== true ||
    receipt.ref.kind !== "secure-content" ||
    receipt.ref.id !== currentKeyRef.id ||
    receipt.ref.revision !== currentKeyRef.revision + 1
  ) {
    return Object.freeze({ kind: "unknown" });
  }

  return Object.freeze({
    kind: "destroyed",
    proof: Object.freeze({
      ref: Object.freeze({
        kind: "secure-content",
        id: receipt.ref.id,
        revision: receipt.ref.revision,
      }),
      keyDestroyed: true,
    }),
  });
}
```

这是 semantic pseudocode，不要求额外 exported helper。WO04-002 service必须在 Application层用等价 closed check/copy/freeze；不得把 receipt cast成 proof，不得把 Host receipt的 `cleanup`或 `idempotencyKey`传给 Domain。invalid/malformed Host response仍由 accepted Host boundary error处理；well-shaped但不能证明 destruction的receipt映射 `unknown`，Session commit=0并进入 existing `PURGE_UNCERTAIN` recovery。

### 4.4 Operation ref import-only change

`operation-ref.ts` 第一行 exact改为：

```ts
import type { ExactRef } from "../../kernel/identity.js";
```

除此之外 export set、grammar、copy/freeze、error verdict与 runtime bytes semantic-equivalent。不得在本文件声明 generic ref或依赖 Host compatibility re-export。

## 5. Contract

### CTR-ITEM-04-001

Session Domain proof boundary：

- **Surface：** internal `SessionKeyDestructionProof` + amended `SessionKeyDisposition`；existing Session core functions/types保持同一 owner。无 public package export。
- **输入 / 输出：** closed proof `{ref,keyDestroyed:true}`与 current encrypted purging record → pure purged proposal；不能证明则 `PURGE_UNCERTAIN`，malformed则 `SESSION_INVALID`。
- **稳定错误：** 不新增 code/context。owner mismatch、revision conflict、invalid transition、purge uncertainty沿既有 exact precedence。
- **Mock / 消费方：** FX04-016 + Domain tests只证明 pure mapping target；真实 consumer是 WO04-002 Application。Mock不得声称 Host destroy/Keychain/cleanup evidence。
- **版本：** Session core schema仍 `1`，因为 persisted record shape不变；source proof contract `SessionKeyDestructionProof/1`。若 proof/persistence/state/error变化需 Contract review。

### CTR-ITEM-04-002

Operation ref source conformance：

- **Surface：** internal `validateOperationRef` / `OperationRefValidationResult` export set不变；只把 `ExactRef` type import切到 accepted shared kernel。
- **输入 / 输出：** unknown candidate仍映射 exact frozen valid/invalid verdict；本 amendment不改变 grammar、copy/freeze或 error mapping。
- **稳定错误：** validator仍 non-throwing且不创建public error；source import、AST boundary或 existing behavior drift使 focused validation fail closed。
- **Mock / 消费方：** existing operation-ref fixture/test与 new Domain dependency scan；ITEM-02 lifecycle和未来 Operation domain继续消费同一 verdict。
- **版本：** `OperationRefValidationResult`与 grammar version不变；generic source path由 `WO-ITEM-02-002-D` accepted result唯一绑定。

## 6. 行为与边界

- **正向：** exact same key + revision+1 + literal true 从 purging到purged并清 key ref；ephemeral `not-required`保持既有成功。
- **负向：** wrong kind/id/revision、false、extra cleanup/idempotency、receipt property旧形、accessor/Proxy均不被当 destruction proof。
- **边界：** key revision max时无法构造 +1 proof，按 existing invalid bound fail；Session revision max同理。proof input事后 mutation不影响 frozen proposal。
- **并发：** pure Domain不选 winner；两个 proposal仍由 WO04-002 AtomicStore CAS linearize。proof不建立本地 ledger/Map。
- **取消/超时：** pure call同步无 signal/deadline；Application Host dispatch后的取消/timeout仍按 Host receipt/reconciliation truth，不能撤回已毁 key。
- **崩溃/恢复：** Domain没有 durable state；Host receipt由 Application command row持久，重启后重新验证/映射同一 receipt。unknown不自动重放 Host。
- **安全：** Domain error/result无 Host receipt、cleanup、idempotency、key ref ID、owner、path或 raw cause；proof只在 internal transition call存活，result不保留。
- **静态架构：** production Domain root对 Host/Port/Adapter/Storage/Application零 imports；type-only不例外。

## 7. 验收

### 7.1 Fixture `FX-ITEM-04-016` closed schema

新建 `packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json`，UTF-8/LF/final LF/no BOM/CR/NUL；top-level exact key order：

```json
{
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-04-016",
  "imports": [],
  "proofCases": [],
  "forbiddenDependencySegments": []
}
```

- `imports` 恰好两 row，按 source code-unit排序；row exact `{source,typeNames,moduleSpecifier}`，分别冻结两个 Domain source与 kernel specifier。
- `proofCases` exact 12 rows，按 caseId排序；row exact `{caseId,currentKeyRef,disposition,expectedCode,expectedState,expectedKeyScopePresent}`。涵盖 valid、wrong kind/id/revision(-1/same/+2/max overflow)、false、unknown、old receipt property、extra cleanup、ephemeral mismatch。
- JSON不能表达 accessor/symbol/Proxy/`-0`的 case由 test本地 literal descriptor builder构造，不编码 magic sentinel。
- forbidden segments exact `/host/`、`/storage/`、`/adapters/`、`/providers/`、`/ports/`、`/application/`。
- fixture parser必须拒绝 extra/missing/duplicate/wrong order/type；expected不能由 candidate transition生成。

### 7.2 Exact write allowlist

唯一允许修改5个文件：

1. `packages/sdk/src/session/domain/session.ts`
2. `packages/sdk/src/session/domain/operation-ref.ts`
3. `packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json`（new）
4. `packages/sdk/test/item-04/session-domain.test.ts`
5. `packages/sdk/test/item-04/operation-ref.test.ts`

禁止 `session/application/**`（由 WO04-002创建）、ITEM-02 source/test、现有两个 fixture、package/lock/API report/docs、crates、artifact/evidence/cache/node_modules。需要第6个产品文件立即停止 Contract review。

### 7.3 Exact validation argv

`cwd=/Users/yijunwang/code/prologue`、network off、timeout `180s`、expected exit0；child env exact `CI=1`、`NO_COLOR=1`。禁止 package manager wrapper/install/update/coverage/snapshot update。

```text
["node","--version"] => "v24.14.0"
["node","node_modules/vitest/vitest.mjs","--version"] => "vitest/4.1.10 ..."
["node","node_modules/typescript/bin/tsc","--version"] => "Version 5.9.3"

["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-04/session-domain.test.ts",
 "packages/sdk/test/item-04/operation-ref.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest",
 "packages/sdk/src/kernel/identity.ts",
 "packages/sdk/src/session/domain/session.ts",
 "packages/sdk/src/session/domain/operation-ref.ts",
 "packages/sdk/test/item-04/session-domain.test.ts",
 "packages/sdk/test/item-04/operation-ref.test.ts"]

["git","diff","--check","--",<exact five allowlist paths>]
["git","status","--short","--",<exact five allowlist paths>]
```

Vitest/tsc须在一个 CI/NO_COLOR zero-drift wrapper中顺序 spawn；wrapper前后递归 snapshot `pnpm-lock.yaml`与`node_modules/**`的path/type/metadata/symlink target/file SHA-256/entry count，任一 drift失败。临时 synthetic root只能使用 OS `mkdtemp`并 finally删除。

### 7.4 Acceptance matrix 与 DoD

- [x] kernel type imports exact，Domain root AST scan零 Host/Port/Adapter/Storage/Application dependency。
- [x] `SessionKeyDestructionProof` / disposition exact；旧 receipt shape不能通过；其他 Session/Operation semantics无回归。
- [x] valid destruction、false/wrong ref/revision/extra/descriptor/Proxy/revision max、unknown/ephemeral全部按 frozen precedence。
- [x] source exports与 runtime export semantic oracle无意外变化；generic `ExactRef` declaration全 SDK仍唯一在 kernel。
- [x] direct Vitest `--no-cache`、direct strict ES2024 tsc、zero-drift/scoped whitespace全部 exit0。
- [x] reviewer记录5个 post-amendment SHA，unresolved `[]`，标本 WO `done`；WO04-002已回填accepted pins并解锁。

### 7.5 Accepted handoff

Sol XHigh 独立复审结论为 `ACCEPT`，`unresolved=[]`。以下是唯一 accepted post-amendment source/test set：

| Path | SHA-256 |
|---|---|
| `packages/sdk/src/session/domain/session.ts` | `911188d0e0e656f92fb627342e39c179333cb8d0f7615ea89049530dada9cfab` |
| `packages/sdk/src/session/domain/operation-ref.ts` | `bb17eb740e9e57fc7a24ad5c5df3ac021378c42d33ab1aca28c38b65a0b4f54d` |
| `packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json` | `b3c953f6acb7bfd8bf5ce6f701f9cf6b2da4517fc569abf04293999c5e0e372a` |
| `packages/sdk/test/item-04/session-domain.test.ts` | `d71273e3077975ac4aac35466c9e345b8d9b3d2f835d3e956a9a3b395587007f` |
| `packages/sdk/test/item-04/operation-ref.test.ts` | `4d2fdbf51bf4cc8a5c3181326b2e6740134a8bff60743b5e680e330472c710d9` |

验收结果：direct Vitest `--no-cache` 为 `2 files / 27 tests passed`；direct strict ES2024 NodeNext tsc、scoped diff check与zero-drift wrapper均通过。zero-drift snapshot为 `1433` entries，digest=`3db1ad62309f0b98b14a14b1d3ff51ff077157049e8a1cfebb35316d3116be22`。

## 8. 失败与恢复

- WO02-002-D未 accepted、kernel signature/digest漂移或仍有第二 declaration：零 ITEM-04产品写入。
- 需要改变 Host receipt、Session persisted schema/state/error/public surface或第6个文件：停止并回到对应 owner，不在 Domain猜。
- partial import migration或旧/新 disposition并存不可 accepted；test失败不能靠 type cast、skip、fixture修改现有 accepted oracle或 scanner exemption解决。
- crash后从 source bytes重新跑 focused oracle；无 local cache/durable product state。清理仅限本任务 new fixture，禁止 reset/clean/stash共享工作树。

## 9. 开工顺序

1. 核对 WO02-002-D accepted handoff与 §2 current inputs；记录5 path scoped status。
2. 先写 FX04-016、independent proof table与 AST dependency oracle。
3. 改 `operation-ref.ts` type source；改 `session.ts` shared-kernel imports与 exact proof/disposition validator。
4. 更新两个 focused tests，证明所有既有 behavior与新 source boundary；不动 application/Host。
5. 在 exact zero-drift wrapper运行 direct Vitest/tsc/scoped checks；reviewer记录 post-amendment SHA并标 done。
6. 向 WO04-002交付 `SessionKeyDestructionProof/1`、mapping规则和 accepted digests；向 WO01-003交付 Domain zero-Host-import结果，不创建额外结果目录。
