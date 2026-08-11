# WO-ITEM-05-006 Product Function definition / Admin / Contract relation truth

> 本文件是本 Work Order 的唯一设计入口。真实 source、直接上下游、generic Admin 与 Host transaction 能力已经审计；但 shared Contract 还没有形成可实现 fixed point。第 4～8 节冻结唯一可接受的最小修订目标，不授权执行者先写第二 ledger、普通 read-then-CAS relation、进程锁或产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-006` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-004` / `BEH-ITEM-05-002`、`BEH-ITEM-05-007`（conditional） |
| Conditional definition / registration / fixture schema | `1` / `1` / `1` |

**不可开始开发。** 本 Action 是 ProductFunction definition Admin 的唯一业务写 owner，也是 ProductFunction→Contract definition relation 的唯一领域 owner；但当前 ITEM-06 create/update 只能提交一条 resource row，ITEM-02 `AtomicStorePort` 也只有单 row CAS，无法与两个 Contract relation delta 在同一线性化点提交。与此同时，public definition 缺 compiler、完整 model requirement、JSON-safe budget、closed bounds、canonical bytes、registration、错误映射和 fixture。任何 Runtime 现在实现都必须猜 Contract 或制造非原子引用真相，因此本页保持 `incomplete / blocked`。

## 0. 当前 blockers 与唯一解锁路径

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-006-01` | Plan allowlist 没有 ProductFunction domain registration/composition 与 closed fixture；若把 codec、query、ledger wiring 塞进 application/Port 会破坏层次并产生第二 owner | ITEM-05 Plan / ACT-006 owner | 接受第 3.2/7.1 节新增 `function-admin-registration.ts` 与 `product-function-admin-v1.json`，fixture ID 固定 `FX-ITEM-05-014` | Plan action/fixture/validation 表与本页逐字一致；registration 是唯一 ProductFunction Admin composition，Port type-only、application 不 import Store/Clock |
| `BLOCK-05-006-02` | `ProductFunctionDefinition` 没有 schemaVersion/compiler/closed object 规则；function/ref/descriptor/model/structured/timeouts/budget/result/retry 的 bounds、optional/absent 与 validation precedence 均未冻结 | ITEM-05 CTR-004 owner | 接受第 4.1～4.4 节 `compileProductFunctionDefinitionV1(unknown)`、exact schema、关系约束与 canonical JSON | shared Contract 逐字段/逐字节等价；fixture 对每字段、边界、missing/extra/undefined、order 和一位 mutation 都敏感 |
| `BLOCK-05-006-03` | 当前 purpose selection 只保存 `requirementsFingerprint`，不能在 prepare 时重建或验证 ITEM-03 `ModelCapabilityRequirementV1`；exact selection 又没有 requirement | ITEM-03 CTR-003/ACT-008 与 ITEM-05 CTR-004共同 owner | ITEM-03 接受 closed requirement compiler/canonical bytes；ITEM-05 definition 改为第 4.1 节 `modelPolicy={selection,requiredCapabilities}`，不接受 caller digest | 同一 accepted requirement type/compiler由 Admin 与 resolution共同消费；definition保存完整 safe requirement，fingerprint只由 compiler派生；无第二能力语义 |
| `BLOCK-05-006-04` | `StructuredMode.outputContract` 可与 `outputContractRef` 漂移；`native_required` 又未要求 native structured capability | ITEM-05 CTR-004 + ITEM-03 StructuredMode owner | 接受第 4.2 节 equality/capability invariants | compiler negative vectors分别拒绝 wrong kind/id/revision、native capability false；prepare不需要猜哪一个 output ref |
| `BLOCK-05-006-05` | `budget.maxCostMicros: bigint` 不能通过当前 `AtomicStorePort` safe data clone/codec round trip；timeouts、token、cost、media type 与 canonical omission 也无唯一范围 | ITEM-05 CTR-004 owner；ITEM-02只提供现有safe graph | 将 public cost 改为 positive safe integer并接受第 4.2 节 bounds；若要 bigint，必须先由 ITEM-02 接受新 durable scalar/codec，不得在本 Action stringify 偷换 public type | definition、snapshot、Store decode可 detached/deep-freeze；boundary/literal hash vectors exact；无 bigint、NaN、Infinity、`-0` 进入 Store value |
| `BLOCK-05-006-06` | ProductFunction create/update/delete必须与 outgoing Contract relation add/remove 原子提交，Contract delete也必须与 relation truth共用线性化点；generic mutation和Host均无该 seam | ITEM-06 mutation primitive + ITEM-02 Host transaction owner；ACT-006是领域 adapter owner | 接受第 3.3/4.8 节 narrow `AdminResourceMutationTransactionAdapter` 与 ProductFunction relation transaction；create/update/delete/relation/Contract tombstone由真实Host transaction复验并一次提交 | accepted source可证明 all-or-zero；add先赢→Contract delete in-use，delete先赢→Function mutation失败；禁止循环 commit、JS mutex、lease、Map、eventual index或补偿冒充原子性 |
| `BLOCK-05-006-07` | WO-004 要求同一 truth 链持有 pre-dispatch Contract use guard，但 ITEM-04 dispatch fence 与 terminal/reconciliation release proof 尚无 accepted窄接口 | ITEM-04 fence owner + ITEM-05 WO-007/008；ACT-006 relation Port owner | 接受第 3.4/6.5 节 guard handoff：guard建立与dispatch fence同transaction，释放只凭durable terminal/reconciliation proof | `function-repository.ts` 的 accepted Port 能被 WO-007/008直接消费；crash/unknown保持guard；delete/dispatch最多一个合法顺序；无wall-clock/进程退出释放 |
| `BLOCK-05-006-08` | ProductFunction delete policy与snapshot/receipt冲突：shared snapshot允许`tombstoned`，receipt含generic无法证明的字段，`FUNCTION_IN_USE`又没有当前P0触发 | ITEM-05 public Contract owner | 接受第 4.6/5.3 节：live snapshot只`active`；delete=`preserve_frozen_snapshot`并原子移除outgoing definition relations；P0 Admin不产生`FUNCTION_IN_USE` | shared types、CTR表、WO-013一致；旧frozen run仍用exact snapshot，新freeze/get失败；无旧definition tombstone snapshot、memory replay flag或伪changed digest |
| `BLOCK-05-006-09` | generic duplicate/tombstone/idempotency/cursor/Host/transaction failures没有closed Function映射；Contract relation/model/descriptor validation路径与优先级不唯一 | ITEM-05 shared error owner | 接受第 5.2/5.3 节 error factory、safe issue code/path、mapping与precedence | 每个source code唯一target；malformed/foreign/unknown同safe投影；definition、owner、key、cursor、relation set、raw cause与path不泄漏 |
| `BLOCK-05-006-10` | ACT-005 descriptor candidate尚未 accepted/source不存在；ACT-001/004与ITEM-06 primitive也未完成，ACT-008 model requirement仍 incomplete | 各 predecessor source owner | 仅完成各自 accepted WO allowlist/tests；本 Action只import，不复制compiler/descriptor/Admin/model requirement | WO-001/004/005、ITEM-06 WO-001～004与accepted model requirement均`ready / done`，source/test通过并在第2.2节替换actual pins |
| `BLOCK-05-006-11` | 当前没有 Function Admin fixture、literal preimage oracle、relation race/crash oracle或focused direct argv | ITEM-05 Plan / ACT-006 fixture owner | 接受第 7.2～7.4 节 exact closed schema、38 case、20 mutant与direct argv | Plan登记 `FX-ITEM-05-014`；fixture schema/IDs/order exact；expected digest不由production helper生成；全部direct命令可在clean tree运行 |

解锁顺序固定：先由 shared owners关闭 `01～09、11`，同步 Plan/Contract/Behavior、README投影及受影响WO pins；逐节评审本页conditional target。全部字段、byte、owner、transaction语义等价后，设计状态才可改为`ready`。随后关闭execution-only `10`并填actual source pins；只有直接前置全部`ready / done`且设计无漂移，执行状态才可改为`ready`。任何上游接受值与本页不等价时必须重审，不能只改状态。

## 1. 功能与目标

### 1.1 真实职责

本 Action 交付一个原子能力变化：把 closed ProductFunction definition 变成 owner-isolated、versioned、CAS/idempotent Admin resource，并同步维护它对 exact input/output Contract revisions 的 durable definition relations。

- `compileProductFunctionDefinitionV1` 在任何 Admin/Host I/O 前校验并 canonicalize完整definition；输出detached、deep-frozen definition/canonical JSON/fingerprint/relation set。
- create/update/get/list/delete只经ITEM-06同一generic Admin ledger/query/tombstone语义；本Action不复制CAS、cursor或receipt状态机。
- create/update/delete的Function row与Contract relation delta必须在一个domain transaction内all-or-zero；Contract delete读取同一truth。
- ProductFunction metadata可以在PromptBuilder未attach、exact Model已删除或purpose未绑定时存在；可管理不等于可执行。WO-007才冻结/证明可用性。

### 1.2 用户结果

- App能注册一个输入Contract、输出Contract、PromptBuilder descriptor、Model resolution requirement及有界运行策略明确的ProductFunction，并通过exact revision管理它。
- Contract不会因并发delete与Function mutation形成悬挂definition；stale Function ref不会silent latest。
- same key/same command在crash/restart后返回原terminal truth且不重复Clock、row或relation mutation；same key/different command在任何domain write前冲突。
- Function update/delete不改变已冻结Operation；新prepare只接受新explicit ref，delete后新get/freeze失败。

### 1.3 明确非目标

- 不执行PromptBuilder，不检查callback是否已attach，不调用Model resolution/Provider，不校验input/output instance，不创建Operation/Attempt/Event/ResultResource。
- 不在Admin时读取exact Model或purpose catalog；这类读取无法与未来mutation形成有效可用性保证，只由WO-007/ITEM-03 resolution负责。
- 不实现Tool/MCP/Agent loop、任意外部effect、App repository/entity、draft/view/status对象或consumer-specific schema。
- 不创建第二generic Admin、ledger、tombstone、cursor、SHA、ExactRef、Clock、relation index、retry queue、Map/mutex或latest cache。
- 不序列化callback，不把Admin snapshot当freeze/use/dispatch授权，不新增package export、public facade、example、dependency、config或lockfile。

## 2. 必要背景与系统边界

### 2.1 架构边界

固定全局方向是 `App adapter → public facade → application → Port → Host → receipt`。本Action分层如下：Domain compiler只做有界pure computation；Application拥有public-shaped顺序/error projection；Port只声明repository与relation transaction边界；registration拥有domain codec与ITEM-06组合；Host拥有storage、Clock、cursor和真实transaction。JS不能声称用进程锁获得跨进程原子性。

ProductFunction definition是声明，不是可执行代码。PromptBuilder字段只保存WO-005 accepted descriptor；Model字段只保存ITEM-03 accepted safe requirement；Contract字段只保存exact refs。callback、secret、provider endpoint、owner、Store handle与dispatch token都不得进入definition/codec/error。

### 2.2 当前 source pins

这些SHA仅记录本次审计的current truth，不是执行许可。上游修订会改变部分SHA；reviewer必须逐项替换literal，禁止目录hash或相近ID替代。

| Source | 当前事实 | SHA-256（hex） |
|---|---|---|
| `AGENTS.md` | WO/single-owner/Host/security/verification规则 | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` |
| `docs/product/requirements.md` | `F-01～F-03` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | layer、exact ref、single writer、CAS/Host/security边界 | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `ITEM-05/README.md` | ACT-006 `incomplete / blocked` | `99e85484f0290c20f04d78d6633f6f92a2b2695bc6be7abef7da8cce156daa63` |
| `ITEM-05/plan.md` | spec `1.0.0-rc.2`；registration/fixture/transaction gap | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `ITEM-05/contract.md` | Contract `1.0.0-rc.2`；definition/Admin gap | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `ITEM-05/behavior.md` | Behavior `1.0.0-rc.2`；only frozen/no-latest principle | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `WO-ITEM-05-001.md` | Contract compiler `ready / blocked` | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` |
| `WO-ITEM-05-004.md` | Contract Admin/relation handoff `incomplete / blocked` | `abadb789cdc10c689e1e4e9d2f8049ecfd721ae13fdbbae2006b6fac90dcfaf2` |
| `WO-ITEM-05-005.md` | PromptBuilder descriptor/lifecycle `incomplete / blocked` | `5838c1e54bf90292131a7692e710bbc315ebc131fa1a214bbaae508a5ff2ca38` |
| `WO-ITEM-05-007.md` | immediate prepare consumer placeholder | `974f4db4721e814a9c358801785ce86a367a8861c955b1e1a5e3c337ace742d8` |
| `WO-ITEM-05-008.md` | run consumer placeholder | `8f6c62ef42c081714b2f0f260e3da8beb62c61fcdd5b8da8e1b2fa50a11c8303` |
| `ITEM-03/contract.md` | Model Contract `1.0.0-rc.10`；public requirement仍`Partial` | `bb2ae632a0e1769717bd0597011efab646dd2df37cd40fa8f7498a74585fc4ea` |
| `WO-ITEM-03-007.md` | Model Admin design `ready / blocked` | `107eb8ca022cc0ceab11bd412dd46df9d79eb2764568ef44ec7811425383df2d` |
| `WO-ITEM-03-008.md` | closed requirement/resolution candidate `incomplete / blocked` | `7f625ca965d32e18340de4d8a8a6a202b0473604e8a03d46794706b3426255fa` |
| `ITEM-06/contract.md` / `behavior.md` | generic Admin `rc.7` / Behavior `rc.8` | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` / `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` |
| `WO-ITEM-06-001/002/003/004/005.md` | Admin primitives；freeze仍incomplete | `ebc8d7562dae2e991669d1ac6e1f5d86b60c53da7ad46a2c38bc11b0a72b1fb0` / `d480cf2661d8f20e098053d99873adeb03c9c4a941118bcba2d6c44d2a6ca608` / `7b8ab84c20736e75ede97df81c46d1d73bd5223ba299c04d28e975ec54289b67` / `d8d8ce9b54b551f48234f2c4af11a3851a522cb43e2832b1ea7bc5598f56d407` / `fa8b4a7a8653919178d1e387dff843ef01f7cf94502249674cd0b7465ec4911f` |
| `packages/sdk/src/host/contract.ts` | accepted Host；AtomicStore只有single-row get/list/commit | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` |
| `packages/sdk/src/storage/atomic-store.ts` | accepted single-row CAS/safe data graph | `d597793093553a40bf0118b958f1f93aa86b91a697e126b8ee216eec2f30b5d1` |
| `packages/sdk/src/kernel/sha256.ts` / `clock.ts` | accepted SHA / Clock helpers | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` / `417b02a9475f4c6e414a82547d46e6f6a9a8b81c9e9474b4af0af93ea188e545` |
| `packages/sdk/src/host/errors.ts` | accepted safe Host error factory | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` |

### 2.3 当前真实 source truth

- `packages/sdk/src/function/`、`packages/sdk/test/item-05/`、`packages/sdk/test/fixtures/item-05/`不存在；没有ProductFunction compiler/repository/registration/test/fixture。
- `packages/sdk/src/kernel/admin/`不存在；ITEM-06 WO-001～005都是文档设计而非可import source。
- Host没有multi-row/domain transaction Port；`AtomicStorePort.commit`一次只提交一个kind/id row，不能证明Function row与Contract relations同一线性化点。
- 当前toolchain事实为Node `v24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10`；只用于第7.4节exact argv pin，不改变Contract。

### 2.4 真实直接上下游

| 关系 | 唯一owner | 本任务消费/提供 |
|---|---|---|
| Contract compiler/Admin | ITEM-05 WO-001/004 | exact active Contract rows、direction与Contract reference truth；本任务不解释第二套schema |
| PromptBuilder descriptor | ITEM-05 WO-005 | `PromptBuilderDescriptorV1`与safe compiler；本任务不attach/resolve/call callback |
| Model requirement | ITEM-03 ACT-008 | closed `ModelCapabilityRequirementV1` compiler/canonical bytes；本任务保存full requirement，不读取catalog |
| generic Admin | ITEM-06 WO-001～004 | exact ref、immutable snapshot、one ledger、one-page query、tombstone；需要新增resource transaction seam |
| Host/storage | ITEM-02 | Runtime-derived owner、Clock、single-row Store及待接受真实transaction；public input永无这些handle |
| immediate consumer | ITEM-05 WO-007 | exact Function ref→frozen Function/Contract/model/attachment facts→prepare；CRUD snapshot不是use authority |
| execution consumer | ITEM-05 WO-008 | frozen definition的timeouts/budget/result/retry policy；不读取latest Function |
| public consumer | ITEM-05 WO-013 | ProductFunction create/update/delete/get/list facade；不得exportrepository/codec/transaction |
| bounded capability consumers | ITEM-07/08/27/30 | 只经public exact refs/typed input；产品entity、prompt和真实consumer schema不进入本source/fixture |

## 3. 架构位置与调用链

### 3.1 Conditional Admin调用链

```text
ProductFunctionApi.create/update/delete/get/list（WO-013 later）
→ FunctionAdminService（本Action；closed wrapper、compiler、safe projection）
→ ProductFunctionRepositoryPort（本Action；narrow typed Admin Port）
→ createProductFunctionAdminRegistration（本Action；domain codec/query/composition）
   ├─ ITEM-06 one shared mutation ledger
   ├─ ITEM-06 mutation/query/delete services
   └─ ProductFunctionRelationTransactionPort（本Action domain Port）
      → accepted ITEM-06 mutation-transaction seam
      → real Host transaction（Function row + Contract relation rows/guards）
→ immutable Admin receipt/snapshot/page
→ FunctionAdminService cross-link validation + public projection
```

compiler失败时repository/Clock/transaction call count均为0。create/update合法时generic ledger先决定replay/conflict/intent，只有durable prepared intent才进入relation transaction；delete复用同ledger并在一个transaction写Function tombstone、移除definition relations。get/list不读取relation rows。

### 3.2 Conditional module owner matrix

| File | 唯一职责 | 永久禁止 |
|---|---|---|
| `function/domain/product-function.ts` | definition/types/compiler、canonical JSON、fingerprint、relation set、pure validation error | Store/Clock/Admin service、Model/Contract lookup、attachment callback、I/O、Date/random/cache |
| `function/application/function-admin.ts` | public-shaped create/update/delete/get/list顺序、compiler调用、repository output/error safe projection | Store/Clock/codec/ledger/preimage、relation implementation、freeze/use/model lookup |
| `function/ports/function-repository.ts` | typed Admin repository、ProductFunction relation transaction与后续use-guard窄Port declarations | implementation/state、AtomicStore loop、Map/mutex、public export、generic bag |
| `function/function-admin-registration.ts` | ProductFunction nested codecs/query/patch/registration、one shared ledger wiring、relation transaction adapter composition | Contract registration、second generic algorithm/ledger、public facade、callback registry、latest lookup |
| `fixtures/item-05/product-function-admin-v1.json` | closed literal definition/Admin/relation/race/crash oracle |产品schema/prompt/body/secret/owner/path/callback、runtime-generated expected |
| `test/item-05/function-admin.test.ts` | independent literal/hash oracle、recording Admin/transaction probes、mutant rejection | production implementation、real Host transaction security claim、写fixture |

### 3.3 Missing generic/Host transaction seam

Conditional ProductFunction relation Port只接受closed typed facts；它不暴露任意multi-row batch：

```ts
export interface ProductFunctionDefinitionRelationV1 {
  readonly contractRef: ExactRef<"contract">;
  readonly roles: readonly ("input" | "output")[];
}

export interface ProductFunctionRelationCommitInputV1 {
  readonly schemaVersion: 1;
  readonly commandKind: "create" | "update" | "delete";
  readonly functionRefBefore?: ExactRef<"product-function">;
  readonly functionRefAfter: ExactRef<"product-function">;
  readonly functionCommit: StoreCommit<
    AdminStoredRecord<"product-function", ProductFunctionAdminDefinitionV1>
  >;
  readonly remove: readonly ProductFunctionDefinitionRelationV1[];
  readonly add: readonly ProductFunctionDefinitionRelationV1[];
  readonly relationSetBeforeDigest: `sha256:${string}`;
  readonly relationSetAfterDigest: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly resourcePhaseKey: `sha256:${string}`;
}

export type ProductFunctionRelationCommitResultV1 =
  | Readonly<{ outcome: "committed"; storeReceipt: StoreCommitReceipt;
      relationReceiptDigest: `sha256:${string}` }>
  | Readonly<{ outcome: "contract_unavailable";
      role: "input" | "output" }>
  | Readonly<{ outcome: "contract_direction_mismatch";
      role: "input" | "output" }>
  | Readonly<{ outcome: "resource_conflict"; currentRevision: number }>
  | Readonly<{ outcome: "relation_guard_changed" }>;

export interface ProductFunctionRelationTransactionPort
  extends AdminReferenceTruthAdapter<
    "contract",
    ContractAdminDefinitionV1
  > {
  commitDefinitionMutation(
    input: ProductFunctionRelationCommitInputV1,
  ): Promise<ProductFunctionRelationCommitResultV1>;
  inspectFunction(input: Readonly<{
    targetRef: ExactRef<"product-function">;
    commandFingerprint: `sha256:${string}`;
  }>): Promise<ReferenceGuardSnapshot<"product-function">>;
  commitFunctionTombstone(input: Readonly<{
    prepared: ReferenceGuardSnapshot<"product-function">;
    mutation: ProductFunctionRelationCommitInputV1;
  }>): Promise<ProductFunctionRelationCommitResultV1>;
}
```

`functionCommit`仍由ITEM-06 prepared intent唯一产生；domain Port不能改变row bytes、Clock、revision、receipt或key。transaction复验：owner；Function expected row/revision/value digest；remove exact等于旧live definition relation set；add Contract rows仍为same-owner exact active revisions且direction匹配role；Contract delete guard revisions；然后all-or-zero提交Function row及relation delta。返回proof必须被ITEM-06 resource phase codec保存并在恢复时逐项重验。ProductFunction registration把`inspectFunction/commitFunctionTombstone`适配成自己的`AdminReferenceTruthAdapter<"product-function",...>`；inspect固定incoming count `0`，但commit必须原子移除outgoing relations，所以禁止用ITEM-06 no-active single-row factory。

当前generic `AdminMutationService`没有注入该Port的位置，Host也没有实现，因此这是设计/执行硬门。最小接受面是ITEM-06新增domain-owned resource mutation adapter seam，ITEM-02提供真实atomic实现；不得把普通多个`AtomicStorePort.commit`封装进同名method。

### 3.4 WO-007/008 active-use guard handoff

Definition relation只证明active Function definition引用Contract。WO-007/008在prepare/dispatch期间还需要同truth owner持有use guard：

- guard identity至少绑定exact Function、input/output Contract、Operation、Attempt与dispatch-fence digest；同一Contract承担两种role时只建一个guard entry但roles保留固定顺序。
- guard add必须与ITEM-04 dispatch fence同transaction；guard先线性化则Contract delete拒绝，Contract tombstone先线性化则guard失败且Provider call 0。
- terminal success/failure/cancel只有在ITEM-04 durable terminal proof已同transaction确认后才能release；post-dispatch unknown/reconciliation不release。
- crash、restart、Promise drop、wall-clock、lease expiry、callback detach都不释放guard。历史freeze receipt本身不是active guard。

当前ITEM-04未冻结所需fence/release proof，所以本页不伪造method字段。关闭BLOCK-07时，ACT-006 owner必须把accepted exact types加进同一个`ProductFunctionRelationTransactionPort`；WO-007/008只能消费该Port，不能另建use index。

## 4. 技术逻辑

### 4.1 Public definition、compiled output与Admin types

shared Contract必须接受以下byte-equivalent shape；`ModelCapabilityRequirementV1`与`PromptBuilderDescriptorV1`只能import accepted upstream source：

```ts
export interface ProductFunctionDefinitionV1 {
  readonly schemaVersion: 1;
  readonly functionId: string;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly promptBuilder: PromptBuilderDescriptorV1;
  readonly modelPolicy: Readonly<{
    readonly selection:
      | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
      | Readonly<{ kind: "purpose"; purpose: string }>;
    readonly requiredCapabilities: ModelCapabilityRequirementV1;
  }>;
  readonly structuredMode: StructuredMode;
  readonly timeouts: Readonly<{
    readonly builderMs: number;
    readonly modelTotalMs: number;
    readonly validatorMs: number;
    readonly operationTotalMs: number;
  }>;
  readonly budget: Readonly<{
    readonly maxOutputTokens?: number;
    readonly maxCostMicros?: number;
  }>;
  readonly resultPolicy:
    | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
    | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;
  readonly retryOverrides: readonly (
    "timeouts" | "budget" | "model_selection"
  )[];
}

export interface CompiledProductFunctionDefinitionV1 {
  readonly definition: ProductFunctionDefinitionV1;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly relationSet: readonly ProductFunctionDefinitionRelationV1[];
  readonly relationSetDigest: `sha256:${string}`;
  readonly metrics: Readonly<{ canonicalUtf8Bytes: number }>;
}

export function compileProductFunctionDefinitionV1(
  input: unknown,
): CompiledProductFunctionDefinitionV1;

export interface ProductFunctionSnapshot {
  readonly ref: ExactRef<"product-function">;
  readonly definition: ProductFunctionDefinitionV1;
  readonly fingerprint: `sha256:${string}`;
  readonly state: "active";
}
```

`ProductFunctionCreateInput/UpdateInput/DeleteInput/ListInput`保留当前method意图，但definition/replacement改为V1；list optional refs保持optional。delete receipt改用WO-004 conditional `DefinitionMutationReceipt`：`previousRef,ref(tombstone),commandFingerprint,mutationReceiptRef,state="tombstoned"`。snapshot不允许`tombstoned` value。

source-internal Admin declarations：

```ts
export interface ProductFunctionAdminDefinitionV1 {
  readonly schemaVersion: 1;
  readonly compiled: CompiledProductFunctionDefinitionV1;
}

export interface ProductFunctionAdminPatchV1 {
  readonly schemaVersion: 1;
  readonly replacement: CompiledProductFunctionDefinitionV1;
}

export interface ProductFunctionAdminFilterV1 {
  readonly schemaVersion: 1;
  readonly inputContractRef: ExactRef<"contract"> | null;
  readonly outputContractRef: ExactRef<"contract"> | null;
}

export type ProductFunctionAdminSummaryV1 = ProductFunctionSnapshot;

export type ProductFunctionRepositoryPort = Pick<
  TypedAdminService<
    "product-function",
    ProductFunctionAdminDefinitionV1,
    ProductFunctionAdminPatchV1,
    ProductFunctionAdminFilterV1,
    ProductFunctionAdminSummaryV1
  >,
  "create" | "update" | "delete" | "get" | "list"
>;
```

### 4.2 Closed validation、bounds与cross-field invariants

所有compiler/factory/public inputs是plain closed own-enumerable data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/explicit `undefined`/cycle/nonfinite/unsafe integer/`-0`。optional字段只能真实absent。成功输出fresh-copy递归freeze；opaque callback根本不在graph中。

| Field | exact conditional rule |
|---|---|
| `schemaVersion` | literal `1` |
| `functionId` | UTF-8 `1..128` bytes；`^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$`；也是Admin resourceId，不trim/casefold/normalize |
| Contract refs | kind exact `contract`；id同上；revision integer `1..2147483647`；input/output可为同exact ref |
| PromptBuilder | exact WO-005 `kind="prompt_builder_v1",key,version,fingerprint` compiler；不接受旧三字段descriptor |
| Model exact ref | kind `model`；id UTF-8 `1..128`，regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`；revision `1..2147483647` |
| purpose | UTF-8 `1..64`；`^[a-z0-9]+(?:[._-][a-z0-9]+)*$` |
| required capabilities | exact accepted ITEM-03 compiler；input fixed enum order/no duplicate `1..2`；token/option bounds沿用其Contract；caller不提供fingerprint |
| `structuredMode` | `none`键恰好kind；另两variant键恰好`kind,outputContract`且outputContract code-unit/field exact等于definition `outputContractRef` |
| native relation | `native_required`要求`requiredCapabilities.nativeStructuredOutput===true`；其他mode不反向改写requirement |
| `builderMs`,`validatorMs` | integer `1..30000` |
| `modelTotalMs` | integer `1..600000` |
| `operationTotalMs` | integer `1..900000`且分别`>= builderMs,modelTotalMs,validatorMs`；三个phase和不要求`<= operationTotalMs` |
| `maxOutputTokens` | absent或integer `1..2147483647`；若requirement有`minOutputTokens`则必须`>=`它 |
| `maxCostMicros` | absent或positive safe integer `1..9007199254740991`；不是bigint/string/float |
| inline policy | keys恰好`kind,maxEncodedBytes`；integer `1..65536` |
| resource policy | keys恰好`kind,mediaType,maxBytes`；maxBytes integer `1..2147483648` |
| media type | lowercase UTF-8 `3..255`，无参数；`^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$` |
| retry overrides | length `0..3`、无重复，且必须按`timeouts,budget,model_selection`相对顺序；compiler不排序caller array |
| canonical bytes | whole `definitionCanonicalJson` UTF-8 `1..32768` bytes |

Contract active/direction不是pure compiler事实：create/update只有relation transaction确认input ref的compiled Contract direction=`input`、output=`output`后才能commit。Model/PromptBuilder live availability不在Admin读取；WO-007 resolve失败时才`FUNCTION_NOT_EXECUTABLE`。

### 4.3 唯一 validation precedence 与 safe issue

compiler只抛一个frozen `ProductFunctionDefinitionError`，`message="FUNCTION_INVALID"`，enumerable keys恰好`code,retry,recovery,issueRefs`；`issueRefs` exact长度1。path为RFC6901，不含value。优先级：

1. outer plain/closed shape；
2. 字段顺序 `schemaVersion,functionId,inputContractRef,outputContractRef,promptBuilder,modelPolicy,structuredMode,timeouts,budget,resultPolicy,retryOverrides`；
3. 每个nested object按第4.1节声明顺序；array index升序；
4. primitive lexical/range与upstream compiler issue；
5. cross-field：structured output equality→native requirement→operation timeout comparisons→output token comparison；
6. retry order/duplicate；
7. canonical byte limit。

closed `ProductFunctionDefinitionIssueCodeV1`：

```ts
export type ProductFunctionDefinitionIssueCodeV1 =
  | "FUNCTION_DEFINITION_INVALID"
  | "FUNCTION_ID_INVALID"
  | "FUNCTION_INPUT_CONTRACT_REF_INVALID"
  | "FUNCTION_OUTPUT_CONTRACT_REF_INVALID"
  | "PROMPT_BUILDER_DESCRIPTOR_INVALID"
  | "MODEL_POLICY_INVALID"
  | "MODEL_REQUIREMENT_INVALID"
  | "STRUCTURED_MODE_INVALID"
  | "STRUCTURED_OUTPUT_CONTRACT_MISMATCH"
  | "NATIVE_STRUCTURED_CAPABILITY_REQUIRED"
  | "FUNCTION_TIMEOUT_INVALID"
  | "FUNCTION_BUDGET_INVALID"
  | "FUNCTION_RESULT_POLICY_INVALID"
  | "FUNCTION_RETRY_OVERRIDE_INVALID"
  | "FUNCTION_DEFINITION_TOO_LARGE";
```

Admin relation phase另有safe issues `FUNCTION_INPUT_CONTRACT_UNAVAILABLE`、`FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE`、`FUNCTION_INPUT_CONTRACT_DIRECTION_MISMATCH`、`FUNCTION_OUTPUT_CONTRACT_DIRECTION_MISMATCH`；path分别固定`/inputContractRef`或`/outputContractRef`。不回显ref/value/current direction。

### 4.4 Canonical JSON、definition/relation preimages

`UTF8`为无BOM `TextEncoder`；`FRAME`为4-byte unsigned big-endian length加bytes；production SHA只调用accepted `sha256Digest`。Canonical JSON是固定key拼接，不对arbitrary object依赖enumeration/`toJSON`。所有string用`JSON.stringify`，number用canonical base10；optional numeric缺省在canonical JSON写literal `null`，returned definition仍保持absent。

顶层键序exact：

```text
schemaVersion,functionId,inputContractRef,outputContractRef,promptBuilder,
modelPolicy,structuredMode,timeouts,budget,resultPolicy,retryOverrides
```

nested键序：ExactRef=`kind,id,revision`；descriptor=`kind,key,version,fingerprint`；modelPolicy=`selection,requiredCapabilities`；selection exact=`kind,modelRef`、purpose=`kind,purpose`；requirements exact采用ITEM-03 accepted canonical JSON；timeouts=`builderMs,modelTotalMs,validatorMs,operationTotalMs`；budget=`maxOutputTokens,maxCostMicros`；result按variant声明顺序。数组保留accepted caller order。

```text
definitionFingerprint = SHA256(
  UTF8("prologue-product-function-definition-v1\0")
  || FRAME(UTF8(definitionCanonicalJson))
)

relationEntryBytes =
  UTF8("prologue-product-function-contract-relation-entry-v1\0")
  || FRAME(canonicalExactRefBytes(contractRef,"contract"))
  || FRAME(UTF8(fixedJson(roles)))

relationSetDigest = SHA256(
  UTF8("prologue-product-function-contract-relation-set-v1\0")
  || FRAME(relationEntryBytes[0])
  || ...
)

relationMutationDigest = SHA256(
  UTF8("prologue-product-function-contract-relation-mutation-v1\0")
  || FRAME(UTF8(commandKind))
  || FRAME(functionRefBefore
      ? canonicalExactRefBytes(functionRefBefore,"product-function")
      : EMPTY)
  || FRAME(canonicalExactRefBytes(functionRefAfter,"product-function"))
  || FRAME(UTF8(relationSetBeforeDigest))
  || FRAME(UTF8(relationSetAfterDigest))
  || FRAME(UTF8(commandFingerprint))
  || FRAME(UTF8(resourcePhaseKey))
)

relationReceiptDigest = SHA256(
  UTF8("prologue-product-function-contract-relation-receipt-v1\0")
  || FRAME(UTF8(relationMutationDigest))
  || FRAME(canonicalExactRefBytes(storeReceipt.ref,"product-function"))
  || FRAME(UTF8(base10PreviousRevision))
  || FRAME(UTF8(base10Revision))
  || FRAME(UTF8(storeReceipt.valueDigest ?? "null"))
  || FRAME(UTF8(storeReceipt.inputFingerprint))
)

functionIncomingReferenceSetDigest = SHA256(
  UTF8("prologue-product-function-incoming-reference-set-v1\0")
  || FRAME(canonicalExactRefBytes(targetRef,"product-function"))
  || FRAME(UTF8(currentRelationSetDigest))
  || FRAME(UTF8("0"))
)
```

relation set先按Contract ref `id` UTF-16 code unit、再revision numeric排序；同exact ref合并，roles只可能`["input"]`、`["output"]`、`["input","output"]`。空set不合法。`EMPTY`是zero-length bytes，不是字符串；revision用无符号base10。caller order、object insertion order不影响bytes；任一ref/role变化必须改变digest。`inspectFunction`固定`guardRevision=targetRef.revision,referenceCount=0`，但digest绑定current outgoing relation set；tombstone transaction必须复验该digest。relation transaction result中的digest必须exact等于上述receipt preimage，不能接受Host任意字符串。

Admin domain bytes：

```text
adminDefinitionBytes =
  UTF8("prologue-product-function-admin-definition-v1\0")
  || FRAME(UTF8(definitionCanonicalJson))

adminPatchBytes =
  UTF8("prologue-product-function-admin-patch-v1\0")
  || FRAME(UTF8(replacement.definitionCanonicalJson))

patchFingerprint = SHA256(adminPatchBytes)

createChangedFields =
  "[\"functionId\",\"inputContractRef\",\"outputContractRef\",\"promptBuilder\",\"modelPolicy\",\"structuredMode\",\"timeouts\",\"budget\",\"resultPolicy\",\"retryOverrides\"]"

updateChangedFields =
  "[\"inputContractRef\",\"outputContractRef\",\"promptBuilder\",\"modelPolicy\",\"structuredMode\",\"timeouts\",\"budget\",\"resultPolicy\",\"retryOverrides\"]"

changedFieldsDigest = SHA256(
  UTF8("prologue-product-function-admin-changed-fields-v1\0" + changedFields)
)
```

### 4.5 Admin registration、query与snapshot codec

| registration fact | exact value |
|---|---|
| kind | `product-function` |
| definition/filter/summary schema | `product-function-admin-definition-v1` / `1` / `1` |
| registrationVersion | `1` |
| stable sort | exact readonly `['id','revision']` |
| delete capability / policy | `enabled` / `preserve_frozen_snapshot` |
| generic ledger | factory构造恰好一个；create/update/delete共享 |
| resource transaction | required injected ProductFunction relation transaction；无single-row/no-active fallback |
| freeze/attachment | 不由本Port暴露；WO-007 later composition |

Definition codec对caller compiled value重新运行compiler，要求definition/canonical JSON/fingerprint/relation set/digest/metrics逐项exact；max `32768` bytes。Patch同样recompile replacement。update要求`replacement.functionId===ref.id`，禁止rename；same definition fingerprint是`FUNCTION_INVALID` no-op，Clock/transaction commit 0。

Filter public optional refs投影为internal explicit null；filter JSON固定键序`schemaVersion,inputContractRef,outputContractRef`，null或canonical exact ref。list limit `1..200`；cursor absent或opaque UTF-8 `1..4096` bytes且无C0/DEL，不trim/decode/replay/fallback。`matches`只对active ProductFunction definition exact ref equality；两个filter都非null时AND。one Host raw page可产生sparse/empty items，必须原样保留`nextCursor/snapshotDigest`。

snapshot codec ID=`product-function-admin-snapshot`、version1；fixed bytes：

```text
headerJson =
  {"schemaVersion":1,"kind":"product-function","id":id,
   "revision":revision,"appId":appId,"ownerSubjectId":ownerSubjectId,
   "state":"active","fingerprint":definitionFingerprint,
   "createdAtMs":createdAtMs,"updatedAtMs":updatedAtMs}

snapshotBytes =
  UTF8("prologue-product-function-admin-snapshot-v1\0")
  || FRAME(UTF8(headerJson))
  || FRAME(UTF8(definitionCanonicalJson))
```

上面换行仅供阅读；production JSON无whitespace。decode严格tag/two frames/no trailing，closed JSON decode→compiler→rebuild immutable Admin snapshot→re-encode exact。unknown、invalid UTF-8/JSON、cross-link/noncanonical/fingerprint/owner/ref/time drift为Host `STORAGE_CORRUPT`。outer live/tombstone codec只调用ITEM-06 accepted owner，业务delete不使用AtomicStore null。

### 4.6 Public projection与delete语义

- create/update从`AdminMutationReceipt.snapshot.value.compiled`投影ProductFunction active snapshot；要求receipt/snapshot/ref/functionId/fingerprint/relation proof exact。generic snapshot fingerprint必须等于definition fingerprint。
- get只接受exact live revision；absent/foreign/stale/tombstone同形`FUNCTION_NOT_FOUND`，不读取latest。
- list保持one raw page顺序和cursor；summary是full bounded ProductFunctionSnapshot，不含owner/timestamps/Admin receipt/codec/relation set。
- delete policy固定`preserve_frozen_snapshot`。transaction在同一点tombstone Function row并移除其outgoing definition relations；既有active-use guard由其Operation/Attempt生命周期独立保留。
- old frozen bundle/Operation继续使用其exact immutable snapshot；delete后new get/freeze/mutate=`FUNCTION_NOT_FOUND`。callback是否仍attach不改变delete事实。
- P0没有incoming active ProductFunction relation，故Admin不产生`FUNCTION_IN_USE`；shared CTR-004 error表移除此触发。未来新增active relation必须先修订policy/transaction，不得复用旧声明。
- delete public receipt只含`previousRef,ref,commandFingerprint,mutationReceiptRef,state`；无definition、relation count、changedFieldsDigest或replay boolean。

### 4.7 Fixed Admin control order

1. Factory closed-check owner/dependencies/registration/codec/query/transaction descriptor；失败不返回service，所有Host call 0。
2. create：outer exact keys与primitive shape→definition compiler→`resourceId=functionId`→repository.create一次→generic ledger→relation transaction→cross-link/project。
3. update：outer→exact ref/expected equality与base revision `1..2147483646`→replacement compiler→ID equality→repository.update；ledger miss后current live/stale检查优先于no-op reducer；prepared intent后relation transaction一次。
4. delete：outer→exact ref/expected equality/base bound→repository.delete；ledger→current row→Function reference guard count0→prepared tombstone→relation transaction移除old set→terminal receipt。
5. get：exact ref validation→repository.get一次→success cross-link/project；stale不retry。
6. list：outer/ref filters→repository.list一次→ITEM-06 validation/query/one raw page→safe projection；cursor failure不fallback。
7. success-looking output先closed/cross-link/proof validate；malformed或unknown outcome不返回partial。

create/update definition compiler总在ledger lookup前。因此同key replay若caller现在传invalid definition仍先`FUNCTION_INVALID`；另一合法definition则ledger identity conflict优先于resource/Contract/Clock。application不为计算digest预读repository/Contract。

### 4.8 Relation transaction state/CAS/idempotency

```text
Function absent --create prepared+transaction--> live revision 1 + relation set R1
live N --update prepared+transaction----------> live N+1 + (RN → RN+1)
live N --delete prepared+transaction----------> tombstone N+1 + (RN → empty)
tombstone N+1 -------------------------------> never resurrect
```

- public idempotency identity仍是ITEM-06 `owner × commandKind × idempotencyKey`；definition/patch/target/expected/policy/changed fields进入唯一command fingerprint。relation phase key由该prepared command派生，不建第二ledger/key。
- same terminal command直接返回original bytes，relation/Clock/Contract read 0；prepared replay只重放durable `functionCommit + remove/add + digests`，不重compile、重采Clock或改relation delta。
- create/update Contract validation与Function row/relation commit必须同transaction。任一Contract absent/tombstone/wrong direction或guard drift时Function row和all relations均0 commit。
- update delta以old compiled relation set和new compiled relation set纯计算；transaction复验old exact。相同Contract不同role的变化仍反映roles与digest，不多计resource relation。
- same Function revision两个不同key update/delete最多一个winner；loser由exact resource/guard truth返回revision conflict/not-found，不自动read latest、merge、换key或补偿。
- transaction response loss只能以same prepared phase key取得原proof；若Host无法证明committed/not committed，ledger保持prepared并公开Admin unavailable/reconciliation，绝不猜或重复非幂等relation write。

## 5. Contract

### 5.1 Surface / Port / consumers

- **Public surface：** `ProductFunctionApi.create/update/delete/get/list`的definition Admin部分；WO-013只转发同一service，不另建writer。
- **Internal surface：** compiler、typed repository、registration、relation transaction Port；不从package root/testing subpath导出。
- **Input/output：** closed V1 definition + key/CAS/query → immutable active snapshot/page或minimal delete receipt。
- **Mock：** deterministic Clock、accepted generic Admin doubles、scripted transaction proof；Memory double只证明调用/状态，不证明真实cross-row durability。
- **Consumers：** WO-007/008/013与ITEM-07/08/27/30 public callers；所有消费者使用exact ref，不deep import。
- **Version：** definition/registration/fixture/canonical preimage schema1。字段、bounds、regex、numeric representation、ordering、policy、transaction/error trigger变化均需breaking/security review。

### 5.2 Error precedence

| Priority | condition | public result | later calls |
|---:|---|---|---|
| 1 | malformed public wrapper/ref/expected/filter | `FUNCTION_INVALID` | compiler/repository/Host 0（definition wrapper已进入compiler者按compiler issue） |
| 2 | definition compiler issue | `FUNCTION_INVALID` + exact one issue | repository/ledger/Contract/Clock 0 |
| 3 | same ledger identity/different fingerprint | `IDEMPOTENCY_CONFLICT` | resource/Contract/Clock 0 |
| 4 | current Function absent/foreign/stale/tombstone/already-live | not-found/revision/already-exists mapping | relation/Clock按ITEM-06 fence为0 |
| 5 | update no-op | `FUNCTION_INVALID` | Clock/transaction commit 0 |
| 6 | Contract unavailable/wrong direction at transaction | `FUNCTION_INVALID` + role-specific issue | Function row/relation 0 |
| 7 | concurrent Function/Contract guard drift | `FUNCTION_REVISION_CONFLICT` | no retry/latest |
| 8 | Host unavailable/unknown transaction result | `FUNCTION_ADMIN_UNAVAILABLE`或`RECONCILIATION_REQUIRED` | no auto replay |
| 9 | malformed success/codec/proof | `RECONCILIATION_REQUIRED` | no partial output/repair |

`function-admin.ts`拥有本Action唯一`createFunctionAdminError`；只识别accepted branded ProductFunction error、AdminError、RuntimeHostError和transaction result，不按message/name/stack猜code。exact mapping：

| Source | ProductFunction public code |
|---|---|
| compiler/outer/no-op/Contract unavailable/direction mismatch | `FUNCTION_INVALID` |
| Admin `RESOURCE_ALREADY_EXISTS` | `FUNCTION_ALREADY_EXISTS` |
| Admin `RESOURCE_NOT_FOUND\|RESOURCE_TOMBSTONED` | `FUNCTION_NOT_FOUND` |
| Admin/Host `REVISION_CONFLICT`；transaction resource/guard changed | `FUNCTION_REVISION_CONFLICT` |
| Admin/Host `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| Admin/Host `CURSOR_INVALID` | `CURSOR_INVALID` |
| Host `STORAGE_UNAVAILABLE\|CLOCK_UNSAFE\|HOST_TRANSPORT_UNAVAILABLE`；transaction明确unavailable且无unknown commit | `FUNCTION_ADMIN_UNAVAILABLE` |
| Admin contract mismatch/security/delete unexpected；Host corrupt/invalid response；malformed/unknown/commit uncertain | `RECONCILIATION_REQUIRED` |

### 5.3 Stable policy 与safe context

shared code union必须新增`FUNCTION_ALREADY_EXISTS`、`FUNCTION_ADMIN_UNAVAILABLE`；并接受WO-004的global `IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`。固定policy：

| Code | retry | recovery |
|---|---|---|
| `FUNCTION_INVALID` | `never` | `fix_input` |
| `FUNCTION_ALREADY_EXISTS` | `never` | `fix_input` |
| `FUNCTION_NOT_FOUND` | `never` | `refresh_ref` |
| `FUNCTION_REVISION_CONFLICT` | `never` | `refresh_ref` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CURSOR_INVALID` | `never` | `refresh_ref` |
| `FUNCTION_ADMIN_UNAVAILABLE` | `never` | `reconcile` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |

error own enumerable keys只允许`name,code,retry,recovery`加存在时fresh-copied `functionRef/contractRef/issueRefs`；`name="ContractFunctionError"`、`message===code`、`stack=undefined`且frozen。relation errors的optional `contractRef`也不得公开，避免same-owner存在性oracle；issue只有code/path。owner、definition/canonical JSON、model requirement、descriptor、key、cursor、current revision/direction、relation/guard count、Store bytes、Host path、raw cause均不得出现。

## 6. 行为与边界

### 6.1 Cancel / timeout

Admin methods没有`AbortSignal`、deadline或timer；definition里的timeouts只供future invocation，绝不控制CRUD。caller只能在调用前不调用；一旦service开始，丢弃Promise不撤销ledger/transaction。禁止`Promise.race`或timer把已commit结果改称cancelled。

list cursor可能在Host call时已消费；response loss、projection failure或outer cancellation后不自动重放token，只能从无cursor开启新window。future cancellable Admin需要新Contract，不能接收extra `signal`。

### 6.2 Crash / restart / reconciliation

- compiler/ledger prepared前crash：无durable mutation；原合法command可同key重入。
- ledger prepared后crash：只从durable intent恢复same Function commit/relation delta/Clock proof；不重跑patch reducer、Contract selection或Clock。
- transaction committed但response loss：same phase key返回原proof；ledger finalize后same public key返回original terminal receipt。
- transaction outcome unknown：保持prepared，`RECONCILIATION_REQUIRED`；禁止新key绕过、自动补偿、重发关系delta或宣布成功。
- restart必须重建byte-equivalent compiler/codec/registration；PromptBuilder registry为空不改变definition。Function/relations/ledger只由durable Host truth恢复。
- tombstone不physical delete、不复活；旧frozen Operation不因metadata delete被回滚。回滚只可能是未来新显式mutation，不改旧exact ref。

### 6.3 Concurrency / idempotency matrix

| Race | first linearization | fixed loser/result |
|---|---|---|
| same create key/same command | one ledger terminal | byte-equivalent replay；Clock/transaction不增 |
| same key/different valid definition | ledger identity | `IDEMPOTENCY_CONFLICT` before Function/Contract/Clock |
| two update keys at same Function N | one Function+relation transaction | loser `FUNCTION_REVISION_CONFLICT`；不latest retry |
| update vs delete at N | one transaction | other revision conflict/not-found；不能双方success |
| Function relation add vs Contract delete | add first→delete in-use；delete first→add unavailable | Function+relations all-or-zero |
| relation delta vs Contract update | exact Contract revision immutable；both可按各自rows提交 | existing Function仍引用old exact revision；new prepare显式选择 |
| Function delete vs frozen run | either order | frozen old run继续；new freeze/get失败；active use guard仍存在 |
| Contract delete vs dispatch use guard | guard first→delete in-use；delete first→guard fail | Provider call只有guard/fence winner可发生 |
| caller mutates input after call | compiler copied first | stored/returned bytes不变 |

### 6.4 Security / privacy boundary

- Runtime-derived OwnerScope只在composition注入；public出现owner/store/clock/policy/capability digest/relation proof/receipt override均closed reject。
- Domain不读network/filesystem/environment/secret，不执行callback/schema，不访问Model/Contract repository；application也不取得Host handle。
- error/log/event/page/receipt不得含definition、prompt、input/output、Model capability body、descriptor fingerprint、key/cursor、owner、relation set、callback、endpoint、path或stack。
- media type只是validated data；不能触发parser/plugin/dynamic import。禁止`eval`、`Function`、dynamic import、fetch、Date/random进入compiler/digest。
- Host是durability/transaction/cursor最终边界；recording double不能证明跨进程原子性、cursor真实性或OS安全。
- consumer不得deep importPort/registration/codec，也不得把product entity塞入definition的extra字段。

### 6.5 Relation/use guard truth table

| Current truth | operation | result | forbidden alternative |
|---|---|---|---|
| both Contracts active, Function absent | create | Function r1 + normalized relations one transaction | row先写、relations later |
| one Contract tombstoned | create/update | `FUNCTION_INVALID`；zero Function/relation write | commit manageable dangling definition |
| role direction wrong | create/update | role-specific safe issue；zero write | defer direction check toprepare |
| Contract delete after definition relation | guarded delete in-use | Contract remains active | eventual scan/count0 |
| Function update changes one Contract | delta transaction | Function N+1、remove old/add new all-or-zero | temporary no-ref/double-ref window |
| Function delete with no use guard | tombstone + outgoing remove | old freeze preserved | leave relation leak或delete Contract first |
| Function delete with active run guard | tombstone + definition remove；use guard remains | Contract delete仍in-use until durable terminal release | Function delete releasesrun guard |
| crash/unknown run | Contract delete | in-use | timeout/lease/process exit releases |

## 7. 验收

### 7.1 Conditional唯一 write allowlist / denylist

只有BLOCK-01/06/11的shared修订accepted后，执行allowlist才恰好为：

1. `packages/sdk/src/function/domain/product-function.ts`
2. `packages/sdk/src/function/application/function-admin.ts`
3. `packages/sdk/src/function/ports/function-repository.ts`
4. `packages/sdk/src/function/function-admin-registration.ts`
5. `packages/sdk/test/fixtures/item-05/product-function-admin-v1.json`
6. `packages/sdk/test/item-05/function-admin.test.ts`

永久deny：WO-001～005及ACT-007以后任何source/test/fixture；ITEM-02/03/04/06 source；public/testing entrypoint、API report、example；Host/Rust/Tauri/Provider/Operation/Event/ResultResource；package/lock/config/dependency；其他Item与其他fixture。若accepted transaction implementation需新文件，先由其唯一owner修订对应WO/allowlist，本Action不能越界补写。

### 7.2 `FX-ITEM-05-014` closed schema

不重编号既有FX-001～011及WO-004/005条件预留的FX-012/013。root与每个nested object/union均等价JSON Schema `additionalProperties:false`；数组dense且按本节固定顺序；optional用discriminant或absent，不出现`undefined`。所有digest是literal lowercase `sha256:<64 hex>`，test不得调用production helper生成expected。

```ts
interface FxItem05014V1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-014";
  readonly source: Readonly<{
    contractAdminFixtureId: "FX-ITEM-05-012";
    contractAdminFixtureSha256: `sha256:${string}`;
    promptBuilderFixtureId: "FX-ITEM-05-013";
    promptBuilderFixtureSha256: `sha256:${string}`;
    modelRequirementContractSha256: `sha256:${string}`;
  }>;
  readonly registration: Readonly<{
    kind: "product-function";
    definitionSchemaVersion: "product-function-admin-definition-v1";
    filterSchemaVersion: "1";
    summarySchemaVersion: "1";
    registrationVersion: 1;
    sort: readonly ["id", "revision"];
    deleteCapability: "enabled";
    deletePolicy: "preserve_frozen_snapshot";
  }>;
  readonly definitions: readonly FxFunctionDefinitionSeedV1[]; // exact 4
  readonly cases: readonly FxFunctionAdminCaseV1[]; // exact 38 IDs
  readonly mutants: readonly FxFunctionAdminMutantV1[]; // exact 20 IDs
}

interface FxFunctionDefinitionSeedV1 {
  readonly seedId: "exact-inline" | "purpose-resource" |
    "same-contract" | "native-structured";
  readonly definition: ProductFunctionDefinitionV1;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly relationSetBytesHex: string;
  readonly relationSetDigest: `sha256:${string}`;
  readonly adminDefinitionBytesHex: string;
  readonly patchFingerprint: `sha256:${string}`;
  readonly createChangedFieldsDigest: `sha256:${string}`;
  readonly updateChangedFieldsDigest: `sha256:${string}`;
}

interface FxFunctionAdminCaseV1 {
  readonly caseId: string;
  readonly seedId: FxFunctionDefinitionSeedV1["seedId"];
  readonly scenario: "compile" | "create" | "get" | "list" |
    "update" | "delete" | "race" | "crash" | "restart" | "redaction";
  readonly expectedOutcome: "snapshot" | "page" | "delete_receipt" | "error";
  readonly expectedCode: string | null;
  readonly expectedFunctionRevision: number;
  readonly expectedRelationCount: number;
  readonly expectedClockCalls: number;
  readonly expectedRepositoryCalls: number;
  readonly expectedTransactionCalls: number;
  readonly expectedDigest: `sha256:${string}`;
}

interface FxFunctionAdminMutantV1 {
  readonly mutantId: string;
  readonly baseSeedId: FxFunctionDefinitionSeedV1["seedId"];
  readonly mutation: string;
  readonly expectedCode: string;
  readonly expectedIssuePath: string;
  readonly expectedZeroCalls: readonly ("repository" | "clock" | "transaction")[];
}
```

case IDs/order exact：

```text
FADM-01-compile-exact,FADM-02-compile-purpose,FADM-03-compile-same-contract,
FADM-04-compile-native,FADM-05-create,FADM-06-create-replay,
FADM-07-create-key-conflict,FADM-08-create-existing,FADM-09-create-invalid-vs-key,
FADM-10-create-contract-missing,FADM-11-create-direction-mismatch,
FADM-12-get-exact,FADM-13-get-stale,FADM-14-get-tombstone,
FADM-15-list-all,FADM-16-list-input-filter,FADM-17-list-output-filter,
FADM-18-list-both-filter,FADM-19-list-sparse-page,FADM-20-list-cursor-error,
FADM-21-update,FADM-22-update-replay,FADM-23-update-key-conflict,
FADM-24-update-rename,FADM-25-update-noop,FADM-26-update-cas-race,
FADM-27-update-contract-delete-race,FADM-28-delete,FADM-29-delete-replay,
FADM-30-delete-update-race,FADM-31-delete-frozen-run,FADM-32-delete-use-guard,
FADM-33-crash-before-prepared,FADM-34-crash-after-prepared,
FADM-35-crash-after-transaction,FADM-36-restart-terminal-replay,
FADM-37-caller-mutation-detach,FADM-38-redaction
```

mutant IDs/order exact：

```text
FMUT-01-extra-key,FMUT-02-explicit-undefined,FMUT-03-bigint-cost,
FMUT-04-structured-output-drift,FMUT-05-native-capability-false,
FMUT-06-timeout-overflow,FMUT-07-operation-timeout-too-small,
FMUT-08-output-token-below-requirement,FMUT-09-media-type-parameter,
FMUT-10-retry-order,FMUT-11-descriptor-without-kind,
FMUT-12-purpose-fingerprint-only,FMUT-13-function-rename,
FMUT-14-latest-get,FMUT-15-ledger-per-method,FMUT-16-row-before-relation,
FMUT-17-read-then-cas-delete,FMUT-18-release-guard-on-crash,
FMUT-19-shallow-freeze,FMUT-20-leak-definition
```

`test/item-05/function-admin.test.ts`必须用test-only independent UTF-8/frame/SHA implementation校验literal；对每个seed逐一翻转definition/relation/admin preimage的tag、field order、null/absent、ref/role与一个byte，并证明expected digest变化。production helper只能作为actual，被测actual与literal比较；mutant必须真能杀死相应错误实现，不能只断言ID存在。

### 7.3 Acceptance matrix

| 类别 | 必须通过 |
|---|---|
| Happy | 四definition compile；create/get/list/update/delete exact snapshots/receipts；same Contract role合并 |
| Negative | closed graph、bounds、descriptor/model/structured/timeout/budget/result/retry、rename/no-op、missing/wrong Contract、foreign/stale/tombstone、unsafe outputs |
| Boundary | UTF-8 1/64/128/255、revision、30s/600s/900s、token/cost/byte maxima、list 1/200、canonical 32768、same ref roles |
| Idempotency | same/different key、A→B→A、prepared/transaction/finalize response loss；same replay relation/Clock 0 |
| Concurrency | create/update/delete CAS；Contract delete/add；relation delta；frozen run与use guard truth tables |
| Cancel/timeout | no Admin timer/signal；Promise drop不撤销；definition timeout只存data；cursor不自动replay |
| Crash/restart | four crash points；prepared exact recovery；unknown reconcile；registration byte-equivalent；no relation leak |
| Security | owner injection/unsafe graph/secret-like fields拒绝；error/page/receipt无definition/key/cursor/owner/raw cause；no effect/dynamic code |
| Mutation strength | 20 mutants逐一失败；独立literal oracle对tag/order/field/ref/role/byte mutation敏感 |

### 7.4 Direct exact argv

全部`cwd=/Users/yijunwang/code/prologue`。设计未accepted时第一条预期抛`DESIGN_NOT_ACCEPTED`且后续不得执行；维护者关闭BLOCK后把`accepted=true`及`pins`填成reviewed actual SHA，届时以下全部expected exit `0`。不得改用wrapper或包管理器命令。

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const accepted=false;const pins={};const required=['packages/sdk/src/function/domain/contract.ts','packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/ports/contract-repository.ts','packages/sdk/src/function/contract-admin-registration.ts','packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/model/domain/resolution.ts','packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts','packages/sdk/src/function/function-admin-registration.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/host/contract.ts','packages/sdk/src/host/errors.ts','packages/sdk/src/storage/atomic-store.ts','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/src/kernel/admin/commands.ts','packages/sdk/src/kernel/admin/stored-record.ts','packages/sdk/src/kernel/admin/mutation-service.ts','packages/sdk/src/kernel/admin/queries.ts','packages/sdk/src/kernel/admin/delete-policy.ts','packages/sdk/src/kernel/admin/tombstone.ts','packages/sdk/src/kernel/admin/delete-service.ts'];if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');for(const p of required){if(!existsSync(p))throw new Error('MISSING:'+p);const h=createHash('sha256').update(readFileSync(p)).digest('hex');if(pins[p]!==h)throw new Error('SHA_DRIFT:'+p)}"]
```

```json
["node","--input-type=module","--eval","import{execFileSync}from'node:child_process';const exact=(a,b)=>{if(a.trim()!==b)throw new Error(a+' != '+b)};exact(process.version,'v24.14.0');exact(execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--version'],{encoding:'utf8'}),'Version 5.9.3');if(!execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','--version'],{encoding:'utf8'}).startsWith('vitest/4.1.10 '))throw new Error('VITEST_DRIFT')"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p='packages/sdk/test/fixtures/item-05/product-function-admin-v1.json',x=JSON.parse(readFileSync(p,'utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),cases='FADM-01-compile-exact,FADM-02-compile-purpose,FADM-03-compile-same-contract,FADM-04-compile-native,FADM-05-create,FADM-06-create-replay,FADM-07-create-key-conflict,FADM-08-create-existing,FADM-09-create-invalid-vs-key,FADM-10-create-contract-missing,FADM-11-create-direction-mismatch,FADM-12-get-exact,FADM-13-get-stale,FADM-14-get-tombstone,FADM-15-list-all,FADM-16-list-input-filter,FADM-17-list-output-filter,FADM-18-list-both-filter,FADM-19-list-sparse-page,FADM-20-list-cursor-error,FADM-21-update,FADM-22-update-replay,FADM-23-update-key-conflict,FADM-24-update-rename,FADM-25-update-noop,FADM-26-update-cas-race,FADM-27-update-contract-delete-race,FADM-28-delete,FADM-29-delete-replay,FADM-30-delete-update-race,FADM-31-delete-frozen-run,FADM-32-delete-use-guard,FADM-33-crash-before-prepared,FADM-34-crash-after-prepared,FADM-35-crash-after-transaction,FADM-36-restart-terminal-replay,FADM-37-caller-mutation-detach,FADM-38-redaction'.split(','),mutants='FMUT-01-extra-key,FMUT-02-explicit-undefined,FMUT-03-bigint-cost,FMUT-04-structured-output-drift,FMUT-05-native-capability-false,FMUT-06-timeout-overflow,FMUT-07-operation-timeout-too-small,FMUT-08-output-token-below-requirement,FMUT-09-media-type-parameter,FMUT-10-retry-order,FMUT-11-descriptor-without-kind,FMUT-12-purpose-fingerprint-only,FMUT-13-function-rename,FMUT-14-latest-get,FMUT-15-ledger-per-method,FMUT-16-row-before-relation,FMUT-17-read-then-cas-delete,FMUT-18-release-guard-on-crash,FMUT-19-shallow-freeze,FMUT-20-leak-definition'.split(',');if(!keys(x,['schemaVersion','fixtureId','source','registration','definitions','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-014'||x.definitions.map(v=>v.seedId).join(',')!=='exact-inline,purpose-resource,same-contract,native-structured'||x.cases.map(v=>v.caseId).join(',')!==cases.join(',')||x.mutants.map(v=>v.mutantId).join(',')!==mutants.join(',')||new Set(cases).size!==38||new Set(mutants).size!==20)throw new Error('FIXTURE_SHAPE');const raw=JSON.stringify(x);if(/authorization|bearer|secret|responseBody|prompt|endpoint/i.test(raw)||raw.includes('/Users/'))throw new Error('SENSITIVE_FIXTURE')"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/function-admin.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/domain/product-function.ts","packages/sdk/src/function/application/function-admin.ts","packages/sdk/src/function/ports/function-repository.ts","packages/sdk/src/function/function-admin-registration.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts','packages/sdk/src/function/function-admin-registration.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n');for(const[x,r]of[['node crypto',/node:crypto|createHash\\s*\\(/],['web crypto',/subtle\\.digest|crypto\\.subtle/],['ambient time',/Date\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|\\bfetch\\s*\\(|import\\s*\\(/],['process state',/\\b(?:Weak)?Map\\s*[<(]|mutex|latest/i],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/],['bigint definition',/maxCostMicros\\??\\s*:\\s*bigint/]])if(r.test(s))throw new Error('FORBIDDEN:'+x);for(const p of fs.slice(0,3)){const x=readFileSync(p,'utf8');if(/AtomicStorePort|ClockPort|createAdminMutationLedger/.test(x))throw new Error('LAYER_IO:'+p)}"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts','packages/sdk/src/function/function-admin-registration.ts','packages/sdk/test/fixtures/item-05/product-function-admin-v1.json','packages/sdk/test/item-05/function-admin.test.ts'];for(const p of fs){const s=readFileSync(p,'utf8');if(/\\r/.test(s)||!/\\n$/.test(s)||/[ \\t]+$/m.test(s))throw new Error('WHITESPACE:'+p)}"]
```

## 8. 失败与恢复

第6.2节定义逐crash-point恢复，第4.8节定义prepared relation phase恢复，第5.2节定义unknown outcome precedence。任何失败都不得创建第二补偿writer：compiler/prepare前失败为零durable mutation；prepared后只重放same durable intent；transaction unknown保持prepared并reconcile；Function tombstone与已dispatch外部事实不可回滚；restart只接受byte-equivalent registration与exact Host truth。

### 8.1 Definition of Done 与 handoff

- [ ] `DOD-01` BLOCK-01～11全部关闭；shared Plan/Contract/Behavior、README/affected WO pins逐字段/逐byte一致；页首设计`ready`。
- [ ] `DOD-02` direct predecessors全部`ready / done`且actual source pins reviewed；页首执行`ready`后才写allowlist。
- [ ] `DOD-03` compiler exact schema/bounds/precedence/canonical JSON/fingerprints/relation set通过；caller mutation与object insertion order不漂移。
- [ ] `DOD-04` Model full requirement、PromptBuilder kind descriptor、structured output equality、JSON-safe budget与result/retry policies完整；无caller digest或bigint Store value。
- [ ] `DOD-05` create/update/delete共享ITEM-06 one ledger，Function row与Contract relation delta由真实transaction all-or-zero；无第二writer/index/lock/read-then-CAS。
- [ ] `DOD-06` relation add/delete、update delta、Function delete/frozen run、Contract use guard/fence races按唯一truth table；crash/unknown不释放guard。
- [ ] `DOD-07` snapshot/page/delete receipt与8-code error policy/cross-links exact；tombstone无definition，P0 Admin不伪造`FUNCTION_IN_USE`。
- [ ] `DOD-08` cancel/timeout/crash/restart/idempotency/reconciliation安全边界完整；same terminal replay的Clock/repository/transaction增量为0。
- [ ] `DOD-09` FX-014 exact root/nested schema、4 seeds、38 cases、20 mutants通过；literal oracle独立且逐mutant有真实kill assertion。
- [ ] `DOD-10` 第7.4节全部direct argv exit0；`node scripts/check-docs.mjs` exit0；scoped whitespace与diff只含allowlist。
- [ ] `DOD-11` review确认无Tool/MCP/loop/effect、callback serialization、product entity、secret/path leakage、deep import、latest、package/lock或其他Item修改。

Handoff只报告：六个allowlist文件、actual source pins、direct命令结果、Function/Contract transaction实现owner与真实Host测试位置、fixture SHA、public type/API review、未决项。任一blocker非空、Host transaction只由Memory/脚本模拟、source pin漂移、或必须越过allowlist时，停止并把本页保持`incomplete / blocked`；不得把后续WO状态当作本Action完成。

## 9. 开工顺序

1. ITEM-05、ITEM-03、ITEM-06与ITEM-02/04 owners按第0节关闭设计 blockers，并同步shared docs、受影响WO与literal source pins。
2. Reviewer逐字段复核第3～6节的schema、preimage、error、transaction与guard语义；不接受近似API或Memory-only原子性。
3. 设计状态改为`ready`后，等待第0节execution predecessor全部`ready / done`；source gate实际通过才可把执行状态改为`ready`。
4. 执行者只修改第7.1节六个文件，依次完成compiler→Port/registration→application→fixture/test，不触碰denylist。
5. 运行第7.4节全部direct argv、docs检查和scoped diff；逐项满足第8.1节DoD后handoff。任何漂移先回到对应唯一owner修订设计，不从实现反推Contract。
