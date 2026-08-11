# WO-ITEM-02-002-A AtomicStore 上游类型与安全错误 Contract amendment

> 本文件是一份独立、正常的 source-sync 技术迭代任务书。执行者只需读取本文件和第 2.1 节明示的已验收source/test；不要读取相邻 WO、聊天记录或 AtomicStore 候选实现来补猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002` |
| 后继 | `WO-ITEM-02-003`；本任务验收前其 execution 保持 `blocked` |

## 1. 功能与目标

`WO-ITEM-02-002` 已建立 Host public types与唯一安全错误 factory。AtomicStore 逐行为设计随后发现五处必须先修正的上游 Contract：

1. delete commit receipt 的 value digest必须能表示 `null`；
2. `REVISION_CONFLICT` 必须携带机器可读 current revision，不能把 number塞进 `safeRef`；
3. fenced commit 必须显式绑定 lease key与fence，不能从 record id猜授权对象；
4. typed codec必须限定为可确定复制、冻结和 roundtrip 的 `CanonicalStoreData`；
5. Atomic idempotency必须按完整 retained rows解释，不能只保存 latest或通过 public capacity/eviction参数改变语义。

本任务只把这些已批准决策同步到 accepted TypeScript source Contract，以一个新focused test固定类型/安全错误行为，并对既有handshake all-code policy regression做一处必要的revision-context同步。完成后，`WO-ITEM-02-003` 可以只实现 AtomicStore kernel，不再修改 public Port、错误 owner或 fingerprint字段。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的已验收源码

```text
packages/sdk/src/host/contract.ts
├── ExactRef / OwnerScope
├── AtomicStorePort / StoreGet / StoreList / StoreCommit
├── CanonicalStoreCodec / StoredEnvelope / StoreCommitReceipt / StablePage
└── 其他 Host Port types（本任务只保持原样）

packages/sdk/src/host/errors.ts
├── RuntimeHostErrorCode / retry / recovery
├── RuntimeHostError
└── createRuntimeHostError

packages/sdk/test/item-02/handshake.test.ts
└── CASE-22 existing all-code policy regression；只允许同步REVISION_CONFLICT context/key断言
```

`contract.ts` 仍可保留现有对 `kernel/identity.ts` 的 type import；`errors.ts` 仍使用本文件已有的 error policy。执行者不需要读取或修改 `manifest.ts`、handshake fixture、AtomicStore源码或其他 Item。`handshake.test.ts` 只有CASE-22 policy loop内的exact分支可改，其他CASE-01～22语义与结构保持不变。

### 2.2 架构位置与唯一调用链

```text
repository / application
→ AtomicStorePort typed command                 # contract.ts唯一type owner
→ AtomicStore validator + codec + mutation      # WO-003后继实现
→ createRuntimeHostError                        # errors.ts唯一error owner
→ immutable typed receipt | safe error
→ future Tauri bridge closed wire               # WO-008消费同一字段规则
```

| 事实 | 唯一 owner | 本任务权限 |
|---|---|---|
| public Host/Store source types | `host/contract.ts` | 修改既有声明；不得在测试或新文件复制第二套类型 |
| error code/policy/factory | `host/errors.ts` | 扩充同一个 context reader与error shape；不得创建第二 factory |
| Atomic record/ledger/cursor state | 后继 `storage/atomic-store.ts` | 本任务不创建、不模拟 |
| full retained idempotency语义 | ITEM-02 Contract + WO-003 | source Contract不增加retention/eviction knob；本任务只禁止产生第二解释 |
| real durable ledger与wire decoder | future Rust/Tauri Host | 本任务不声称 durability，也不修改 adapter/Rust |

### 2.3 明确非目标

- 不实现 AtomicStore、codec validator、CAS、ledger、cursor、lease backend或任何 I/O。
- 不修改 manifest、handshake validator/fixture、旧handshake test的CASE-22外语义、package export、API report、package.json或 lockfile。
- 不增加 public retention limit、eviction policy、current-state reader、lease object、wire codec或新的 error code。
- 不把 JS type test当成 runtime codec validation或真实 Host durability证据。
- 不生成额外产物/evidence目录、结果归档或额外文档。

## 3. 架构位置与调用链

本 amendment位于 Host source Contract层：它只修正后继实现将要消费的type/error owner，不下沉实现状态，也不上移到public facade。第2.2节调用链与owner表是唯一依赖方向；任何把Atomic语义复制进测试type、第二error factory或Tauri adapter的做法都违反架构。

## 4. 技术逻辑

### 4.1 `contract.ts` 必须改成的 Atomic type surface

现有非 Atomic 类型逐 byte语义保持不变。Atomic相关声明必须收敛为以下 exact signatures；`CanonicalStoreData` 在本文件中只声明一次并由所有 Atomic generic消费：

```ts
export type CanonicalStoreData =
  | boolean
  | string
  | number
  | Readonly<object>;

export interface AtomicStorePort {
  get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}

export interface StoreGet<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export interface StoreList<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly queryFingerprint: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export type StoreCommit<T extends CanonicalStoreData> = Readonly<{
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: Readonly<T> | null;
  readonly codec: CanonicalStoreCodec<T>;
  readonly idempotencyKey: string;
  readonly inputFingerprint: string;
} & (
  | { readonly leaseKey?: never; readonly leaseFence?: never }
  | { readonly leaseKey: string; readonly leaseFence: bigint }
)>;

export interface CanonicalStoreCodec<T extends CanonicalStoreData> {
  readonly codecId: string;
  readonly codecVersion: number;
  encode(value: Readonly<T>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<T>;
}

export interface StoredEnvelope<T extends CanonicalStoreData> {
  readonly ref: ExactRef<string>;
  readonly ownerDigest: string;
  readonly codecVersion: number;
  readonly value: Readonly<T>;
  readonly valueDigest: string;
}

export interface StoreCommitReceipt {
  readonly ref: ExactRef<string>;
  readonly previousRevision: number;
  readonly revision: number;
  readonly inputFingerprint: string;
  readonly valueDigest: `sha256:${string}` | null;
  readonly leaseFence?: bigint;
}
```

约束解释也是固定 Contract：

- `CanonicalStoreData` 是top-level source admissibility type：有意排除 `null/undefined/bigint/symbol`，但允许named `interface`、array和generic domain record作为object，不要求消费者添加虚假的string index signature。`StoreCommit.value=null` 是唯一delete sentinel；nested null由runtime graph允许。
- TypeScript的 `object` 分支有意不能静态排除function、class、Date、cycle、accessor、sparse array或非法nested field；这些仍由WO-003 descriptor validator拒绝。generic constraint只防止明显top-level primitive漂移，不能替代运行时closed graph检查。
- canonical codec bytes的accepted runtime bound固定为`0..1_048_576`，write非法为`RUNTIME_OPTIONS_INVALID`、read非法为`STORAGE_CORRUPT`；该bound不增加public type/config field，由WO-003 private validator执行。
- `StoreCommit` 必须是上述 union type，使 `exactOptionalPropertyTypes` 下 only-key、only-fence和显式 `undefined` 在编译期失败；不得退回两个互不关联的 optional interface fields。
- live receipt返回 canonical digest；delete receipt exact 返回 `null`。不得发明 empty-bytes digest、旧value digest、fingerprint或 tombstone digest。
- `StoredEnvelope.valueDigest` 本 amendment保持既有 `string` source type；runtime仍按 shared digest规则验证。不要夹带额外 API tightening。
- `idempotencyKey` 不增加 retention、TTL、capacity或reuse字段。完整 retention是实现语义：WO-003 JS kernel以private fixed `8192` rows、满载新key零mutation、旧key永不silent eviction；真实Host使用durable rows且无versioned retention Contract前不得silent reuse。该决策不需要也不允许在本 amendment中增加第二 public配置面。
- fingerprint preimage由后继实现固定为下列 key顺序；本任务不实现 hash，但 source pair必须支持它：

```text
UTF8("prologue-atomic-commit-v1\0" +
  {"ownerDigest":...,"kind":...,"id":...,"expectedRevision":...,
   "codecId":...,"codecVersion":...,"valueDigest":...,
   "leaseKey":...,"leaseFence":...})
```

实际 JSON 单行无空白；无 lease 时最后两值均为 `null`，有 lease 时 `leaseFence` 为 canonical unsigned-decimal JSON string。`leaseKey` 必须位于 `valueDigest` 后、`leaseFence` 前。

### 4.2 `errors.ts` 必须改成的 exact surface

现有 code union、policy table和 safe-ref grammar不变。只在同一 owner增加 `currentRevision`：

```ts
export interface RuntimeHostError extends Error {
  readonly code: RuntimeHostErrorCode;
  readonly retry: RuntimeHostErrorRetry;
  readonly recovery: RuntimeHostErrorRecovery;
  readonly safeRef?: string;
  readonly causeRef?: string;
  readonly currentRevision?: number;
}

export function createRuntimeHostError(
  code: RuntimeHostErrorCode,
  context?: Readonly<{
    safeRef?: string;
    causeRef?: string;
    currentRevision?: number;
  }>,
): RuntimeHostError;
```

factory的 closed behavior：

- `currentRevision` 只允许 primitive number、`Number.isInteger`、`!Object.is(value,-0)`、范围 `0..2147483647`；不coerce string/bigint，不接受 `NaN/Infinity/-0/fraction/negative/2147483648`。
- `code="REVISION_CONFLICT"` 时 `currentRevision` required；`0`合法并表示 absent current record。
- 其他任何 code禁止 own `currentRevision`；conflict缺失、其他code携带、显式`undefined`都归一成 `HOST_RESPONSE_INVALID`。
- 合法 `currentRevision` 在结果上是 own、enumerable、non-writable、non-configurable property；结果 `Object.isFrozen(error)===true`，`message===code`，`stack===undefined`，没有 enumerable `cause`。
- context仍是 exact plain `Object.prototype` own-enumerable data object；allowed keys闭集变为 `safeRef/causeRef/currentRevision`。symbol、extra、inherited、accessor、class、array、null、Proxy trap异常均非法。
- invalid factory input永远返回 pristine `HOST_RESPONSE_INVALID`，只含既有 `code/retry/recovery` enumerable fields，不复制 untrusted `safeRef/causeRef/currentRevision`。

### 4.3 Factory validation与错误优先级

实现必须按以下顺序，不能先读取不可信 context：

| Priority | 条件 | Exact result / observation |
|---:|---|---|
| 1 | runtime code不在既有 `ERROR_POLICY` own keys | 直接返回 pristine `HOST_RESPONSE_INVALID`；context getter/Proxy trap调用数为0 |
| 2 | valid code，但context非undefined且不是closed plain own-data object | pristine `HOST_RESPONSE_INVALID`；不抛raw exception |
| 3 | safeRef/causeRef/currentRevision任一值非法 | pristine `HOST_RESPONSE_INVALID`；不保留其他合法字段 |
| 4 | `REVISION_CONFLICT` 与currentRevision存在性不匹配，或非conflict携带该字段 | pristine `HOST_RESPONSE_INVALID` |
| 5 | code/context全部合法 | 使用现有policy创建copied/frozen error；只发布允许字段 |

`readSafeContext` 可以继续是private helper，但返回shape必须扩为 `{safeRef?,causeRef?,currentRevision?}`；own key上限从2变3。`instantiateRuntimeHostError` 只在合法 conflict context时定义 numeric descriptor。不得把revision stringify到safeRef、改变message、保留context alias、暴露raw cause或新增export。

### 4.4 Wire compatibility note

本 amendment不修改 Tauri bridge；但是 accepted wire规则已经冻结，后继 WO-008 必须消费：failure error object closed keys为 `code/retry/recovery/safeRef?/causeRef?/currentRevision?`，其中 `currentRevision` 是 JSON integer `0..2147483647`且negative zero非法，对 `REVISION_CONFLICT` required、对其他 code forbidden。malformed relation必须在adapter归一为不含untrusted context的 `HOST_RESPONSE_INVALID`。本任务不要提前建立wire decoder或修改manifest/handshake fixture。

### 4.5 实现控制顺序

1. 只在 `contract.ts` 替换第4.1节 Atomic declarations；其他 Host Port type不改。
2. 在 `errors.ts` 先扩interface和factory context signature，再扩private context reader/instantiate path。
3. 把 code validation移到任何 context inspection之前；所有 descriptor/Proxy读取包在现有safe boundary内。
4. 应用第4.3节 code-field relation；invalid path统一调用现有 `instantiateRuntimeHostError("HOST_RESPONSE_INVALID", undefined)`。
5. 新建 focused test，先写 type positive/negative compile assertions，再写 runtime error/redaction cases。
6. 仅在旧 `handshake.test.ts` CASE-22 all-code loop中，为`REVISION_CONFLICT`传`{currentRevision:0}`并断言第四个key；其他code继续无context且只断言原三键，CASE-22外零改动。
7. 运行第7.4节全部命令；旧handshake regression若仍失败，只能修正上述定点policy分支或本 amendment source，不能改fixture/manifest/其他case。

## 5. Contract

### CTR-ITEM-02-002

- **Surface：** 既有 `RuntimeHostError` / `createRuntimeHostError` 唯一source owner；只增加closed `currentRevision` context/property。
- **输入 / 输出：** stable error code + optional exact plain context；revision conflict必须携带bounded current revision，返回copied/frozen safe error。
- **稳定错误：** factory自身的任何code/context/relation异常统一为pristine `HOST_RESPONSE_INVALID`；不抛raw error、不复制untrusted context。
- **Mock / 消费方：** Atomic JS kernel、MemoryHost、future Tauri wire decoder及所有Host-error consumers；本任务只证明source factory。
- **版本：** Host protocol/manifest schema仍`1.0/1`；改变currentRevision code relation、range、wire encoding或redaction需contract review。

### CTR-ITEM-02-003

- **Surface：** 既有 `AtomicStorePort`及source types；新增 `CanonicalStoreData`，统一generic constraint，`StoreCommit`改为paired-lease union，receipt digest nullable。
- **输入 / 输出：** non-null canonical live value或null delete、owner/id/revision/codec/idempotency/fingerprint与optional exact lease pair；输出type可表达live digest或delete null。
- **稳定错误：** 本任务不实现Port runtime error；source shape为后继冻结 `RUNTIME_OPTIONS_INVALID`、`REVISION_CONFLICT(currentRevision)`、`IDEMPOTENCY_CONFLICT`、`LEASE_LOST`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`。
- **Mock / 消费方：** WO-003 deterministic JS kernel、future MemoryHost/Rust Host、typed repositories；不证明CAS、retention或durability已经实现。
- **版本：** ITEM Contract `1.0.0-rc.16`、envelope schema`1`、capability`storage.atomic@1`；value domain/bounds、fingerprint field order、receipt nullability、lease pair或retention语义变化需contract review。

## 6. 行为与边界

### 6.1 `atomic-contract-amendment.test.ts` 职责

该文件只 import accepted source types/factory。它不创建 fake AtomicStore、不复制 error policy、不读取文档或fixture、不实现 hash。type-only case使用 `satisfies` / assignment与 `@ts-expect-error`，并必须由第7.4节 strict `tsc`真正检查；Vitest转译成功不能代替 typecheck。

既有 `handshake.test.ts` 不是第二focused test owner，只做一个定点compat同步：CASE-22的`ERROR_POLICIES`仍保留全部既有code/policy rows；loop遇到`REVISION_CONFLICT`时调用 `createRuntimeHostError(code,{currentRevision:0})`，期望sorted enumerable keys exact为`["code","currentRevision","recovery","retry"]`并断言值0；其他code仍调用无context factory、keys exact为原`["code","recovery","retry"]`且`"currentRevision" in error === false`。不得改ERROR_POLICIES row、删除断言、拆新case或重写其他CASE-01～22。

至少覆盖以下独立案例：

| Case | Trigger | Exact expected |
|---|---|---|
| `CASE-A01` | scalar、nested-null dense array、type-alias record、named interface与nested generic domain record作为`CanonicalStoreData`/codec generic | 编译通过；Atomic get/list/commit泛型可消费，不要求index signature |
| `CASE-A02` | top-level null、undefined、bigint、symbol作为generic/live T；或 codec T不满足top-level值域 | 每项有定位准确的 `@ts-expect-error` 且strict tsc通过；function/class等object的runtime拒绝明确留给WO-003 |
| `CASE-A03` | unfenced commit；`leaseKey+leaseFence`完整commit | 编译通过，readonly pair保留 |
| `CASE-A04` | only key、only fence、显式key/fence undefined | strict tsc按 `exactOptionalPropertyTypes`拒绝 |
| `CASE-A05` | live/delete `StoreCommitReceipt.valueDigest` | canonical-looking string与`null`可赋值；普通string/undefined拒绝 |
| `CASE-A06` | `createRuntimeHostError("REVISION_CONFLICT", {currentRevision:0})`及max | exact policy、numeric own enumerable immutable field、frozen、message/stack正确 |
| `CASE-A07` | conflict同时含合法safeRef/causeRef，调用后mutate source context | error保留copied值，不alias；无raw cause |
| `CASE-A08` | conflict无revision；非conflict含revision；revision为negative zero/负数/fraction/NaN/Infinity/max+1/string/bigint/undefined | 全部 pristine `HOST_RESPONSE_INVALID`，无三个context字段 |
| `CASE-A09` | context extra/symbol/inherited/accessor/class/array/null/Proxy throw | safe fail closed；getter不作为value执行；无raw exception/context leak |
| `CASE-A10` | runtime unknown code + throwing Proxy context | `HOST_RESPONSE_INVALID`，context trap计数0，证明code-first precedence |
| `CASE-A11` | 普通既有 error合法safeRef/causeRef | 既有code/retry/recovery与freeze/redaction行为不变；无currentRevision property |
| `CASE-A12` | static export/source boundary | 无第二SHA/error/type owner、无retention config/wire/AtomicStore实现、无allowlist外修改 |
| `CASE-A13` | 运行旧handshake CASE-22 all-code policy regression | revision conflict使用0并多一个currentRevision key；其他code仍原三键/policy；既有22-case全部通过且fixture/manifest零改动 |

type negative必须测试真实 `StoreCommit<T>`，不能在测试里复制pair union后测试副本。runtime invalid code可以只在test boundary用type cast触发；production signature仍保持 `RuntimeHostErrorCode`。

### 6.2 行为与兼容性映射

- **Contract：** `CTR-ITEM-02-002/003`；source add `CanonicalStoreData`、Atomic generic constraint、paired lease fields、nullable receipt digest和structured revision error。
- **Behavior：** `BEH-ITEM-02-005/006/008/011`；full retained replay、delete recovery、CAS conflict control fact和safe redaction。
- **版本：** ITEM Contract `1.0.0-rc.16`；Host protocol/manifest schema仍 `1.0/1`。这是当前未发布SDK内的 normal amendment；不得借机改command map或package export。
- **Mock / consumer：** WO-003 JS kernel、future MemoryHost/Tauri Host、所有Atomic repository。该任务测试只证明source type/factory，不证明这些consumer已实现。

## 7. 验收

### 7.1 唯一允许修改

```text
packages/sdk/src/host/contract.ts
packages/sdk/src/host/errors.ts
packages/sdk/test/item-02/atomic-contract-amendment.test.ts
packages/sdk/test/item-02/handshake.test.ts
```

只允许以上 exact 4 paths。`handshake.test.ts` 只允许第6.1节定义的CASE-22定点diff；不得修改或新增 `manifest.ts`、`host-handshake-v1.json`、storage source、package/export/API report、docs、Rust/Tauri、package manifest、lockfile或其他测试。

### 7.2 Definition of Done

- [ ] 第4.1节 exact Atomic type signatures存在；lease pair由source union约束，generic统一绑定 `CanonicalStoreData`。
- [ ] live/delete receipt分别支持 digest/null；没有 tombstone替代digest。
- [ ] 唯一error factory按code-first precedence closed-validate `currentRevision`，只对revision conflict发布结构化number。
- [ ] 既有 error policy/safe-ref/redaction/immutability保持，非法context没有raw leak。
- [ ] 新focused test覆盖`CASE-A01`～`CASE-A12`且type negative由strict tsc实际执行；旧handshake CASE-22关闭`CASE-A13`，仅定点更新且既有22-case语义保持。
- [ ] full retained idempotency没有被误实现成public retention knob或latest-only source字段；本任务没有创建Atomic state。
- [ ] 四条必跑命令（含旧handshake regression）全部exit 0，diff只有4条allowlist path，不生成额外产物/evidence目录。

### 7.3 验收失败 gate

- type变更导致需要第五个source/test/API文件：停止并报告 exact缺口，不扩大allowlist。
- 既有 handshake test失败：只修正本 amendment source或CASE-22的revision-context定点分支；不得改fixture/manifest/其他case迎合实现。
- 无法在一个factory内实现closed relation：停止；不得创建Atomic专用error factory或把revision塞safeRef。
- partial patch可以留working tree供review；未通过Vitest+strict tsc前不得把本WO标done，也不得解锁WO-003执行。
- rollback只需revert本任务4条path的focused patch；没有Host/storage状态可恢复。

### 7.4 必跑命令

Focused Vitest：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/atomic-contract-amendment.test.ts"]
timeout: 120s
expected exit: 0
```

既有 handshake regression（只运行，不修改）：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/handshake.test.ts"]
timeout: 120s
expected exit: 0
```

本 Action strict TypeScript；参数与根 `tsconfig.base.json` 的 ES2024/NodeNext 和全部安全 compiler options一致，不引用当前不存在的 `packages/sdk/tsconfig.json`：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/host/contract.ts","packages/sdk/src/host/errors.ts","packages/sdk/test/item-02/atomic-contract-amendment.test.ts","packages/sdk/test/item-02/handshake.test.ts"]
timeout: 120s
expected exit: 0
```

Scoped whitespace/diff check：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["git","diff","--check","--","packages/sdk/src/host/contract.ts","packages/sdk/src/host/errors.ts","packages/sdk/test/item-02/atomic-contract-amendment.test.ts","packages/sdk/test/item-02/handshake.test.ts"]
timeout: 30s
expected exit: 0
```

## 8. 失败与恢复

本 amendment不产生Host/storage mutation，失败时没有durable state需要对账。type或factory任一验收失败都保持WO-003 execution blocked；只修复四条allowlist path或回退该focused patch，其中旧handshake test严格限于CASE-22 revision policy。不能修改fixture/manifest/其他case、增加第二owner、扩大public API或以跳过strict type case交付。若accepted上游事实与第4节冲突，停止并报告具体symbol/field/行为差异。

## 9. 开工顺序

1. 核对第2.1节两份accepted source与一个既有policy regression仍是WO-002产物；若已出现同义第二owner或CASE-22已漂移，先报告。
2. 按第4.1节同步 `contract.ts`，不移动其他类型。
3. 按第4.2/4.3节同步 `errors.ts`，先完成code-first fail-closed，再发布字段。
4. 在新test写`CASE-A01`～`CASE-A12`，先让strict type negative成立，再跑runtime cases；最后以旧CASE-22定点同步关闭`CASE-A13`。
5. 运行第7.4节四项检查，确认实际diff只含四条allowlist path，且handshake diff只在CASE-22 loop。
6. 交付只报告改动文件、命令结果与未决问题；由维护者把本WO标done并将WO-003 execution解锁，不创建额外目录。
