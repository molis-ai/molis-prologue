# WO-ITEM-34-002 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-002</code> |
| 主题 | revisioned extraction/refinement policy service 与 default-off resolution |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-A</code> |

## 当前结论

**不可开始开发。** 目标不是新增 <code>memory-auto-refine-policy</code> Admin kind，而是成为 ITEM-19 已引用的唯一 <code>memory-extraction-policy</code> definition owner。该 owner mapping 尚未写入 ITEM-19 current Contract，且 WO-001 尚未完成。

| Blocker | 唯一 owner | 最小修订 | Exact unlock |
|---|---|---|---|
| policy kind owner 未签署 | ITEM-19 + ITEM-34 design | ITEM-19 明确只引用、ITEM-34 定义/存储；删除任何第二 policy 语义 | 两 Item Contract mapping frozen；current Contracts/source与direct tests一致 |
| domain codec 未冻结 | WO-001 | 完成 closed codec/digest | WO-001 done；exact symbols与direct commands通过 |
| single-row CAS + retained idempotency receipt seam 未冻结 | ITEM-02 | 冻结一条domain row CAS与owner receipt的线性化/replay，不复制ledger或multi-record transaction | owner WO done；exact symbols/source/tests与direct commands通过 |

## 1. 功能与目标

### 背景与用户结果

自动提炼必须显式 opt-in 且可精确版本化。已持久化 PlanSpec/receipt/event 继续按 frozen revision 解释；但 App 更新 policy 或设为 <code>mode="off"</code> 后，在途 Operation 的每个新 external Effect fence 都必须发现 current head 漂移并停止，已 dispatch Effect 只 reconcile。Automatic trigger 还必须经 ITEM-34 同 owner 的 revisioned TriggerPolicyBinding 解析 exact policy；key 为 Runtime owner+trigger+targetScope，absent/unbound 默认 none，signal 不能选 policy。关闭状态只有 <code>mode="off"</code> 一份 truth，不存在冗余 <code>enabled</code>。未找到、mode=off、binding 无效或 trigger/scope 不允许时，在创建 Operation、读取 source 或调用 extractor 前停止。

### Exact application API

~~~ts
interface MemoryRefinementPolicyService {
  put(input: {
    policyId: string;
    definition: Omit<
      MemoryRefinementPolicy,
      "ref" | "owner" | "fingerprint"
    >;
    expectedRef?: ExactRef<"memory-extraction-policy">;
    idempotencyKey: string;
  }): Promise<MemoryRefinementPolicy>;

  get(ref: ExactRef<"memory-extraction-policy">):
    Promise<MemoryRefinementPolicy>;

  bindAutomaticTrigger(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
    policyRef: ExactRef<"memory-extraction-policy">;
    expectedBindingRevision: number;
    idempotencyKey: string;
  }): Promise<MemoryRefinementTriggerPolicyBinding>;

  unbindAutomaticTrigger(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
    expectedBindingRevision: number;
    idempotencyKey: string;
  }): Promise<MemoryRefinementTriggerPolicyBinding>;

  getAutomaticTriggerBinding(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
  }): Promise<MemoryRefinementTriggerPolicyBinding | undefined>;

  resolveAutomaticTrigger(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
  }): Promise<Readonly<{
    binding: MemoryRefinementTriggerPolicyBinding;
    policy: MemoryRefinementPolicy;
  }> | undefined>;

  resolveForStart(input: {
    policyRef: ExactRef<"memory-extraction-policy">;
    trigger: MemoryRefinementTrigger;
    targetScope: MemoryScope;
    requestedDeadlineMs: number;
  }): Promise<MemoryRefinementPolicy>;

  assertCurrentForEffect(input: {
    frozenPolicyRef: ExactRef<"memory-extraction-policy">;
    frozenPolicyFingerprint: Sha256Digest;
    effectKind: "source_snapshot" | "source_utf8_read" | "product_function"
      | "pending_resource_stage" | "candidate_prepare"
      | "pending_request" | "candidate_eligibility"
      | "source_availability" | "memory_accept";
  }): Promise<MemoryRefinementPolicy>;
}
~~~

### 非目标

不创建 Operation、source / candidate / Memory、Pending、policy / scan composition 或 trigger adapter；不注册 ITEM-06 新 resource kind；不持有 Memory repository；不存 hard deny list；无 UI / settings。

## 2. 必要背景与系统边界

Public owner 由 Runtime composition 派生，<code>put</code>不得接收 owner。policyId safe ID；create 时 expectedRef absent → revision1；update 时 expectedRef kind/id/owner lane 必须 exact 且 next revision=current+1。definition schemaVersion 必须 1。

Policy 是**用户/管理员允许的上限**，不是 authority：

- allowedKinds、targetScopes、triggers 仅能缩小；
- hard deny、安全分类、approval、owner authority 不存入 policy；
- rules extractor必须使用policy内嵌immutable closed ruleset definition/fingerprint，禁止第二ruleset ref/repository或latest resolution；
- auto authority 由 WO-004 / 006 纯求交 ITEM-12 / 24 owner receipts；本 service 不生成 composite decision；
- ProductFunction/model proposal始终manual-only；confidence是integer且仅用于排序/展示；
- <code>maxPromotions=0</code>合法，表示即使 mode auto 也不能写。

## 3. 架构位置与调用链

~~~text
App -> runtime.memory.refinement.policies.put
  -> derive Runtime OwnerScope
  -> closed codec + policy fingerprint (WO-001)
  -> command fingerprint / idempotency lookup
  -> ITEM-02 AtomicStore CAS
  -> frozen exact policy

App -> policies.bindAutomaticTrigger / unbindAutomaticTrigger
  -> derive Runtime OwnerScope + composite key(trigger,targetScope)
  -> exact policy validation + binding fingerprint
  -> same repository command ledger + CAS single current binding revision
  -> frozen bound/unbound row

explicit start -> resolveForStart(exact policyRef)
  -> exact get
  -> mode/trigger/scope/deadline checks
  -> frozen policy OR stable fail-closed error
  -> no scheduling in this WO

automatic ITEM-04 delivery claim reserved -> resolveAutomaticTrigger(owner,trigger,targetScope)
  -> current binding get (absent/unbound => none)
  -> exact policyRef/fingerprint and same-owner validation
  -> policy current-head/mode/trigger/scope validation
  -> frozen binding + policy OR none
  -> caller CAS-binds this routing/none into the ITEM-04 claim before start/skip

each new external Effect fence -> assertCurrentForEffect
  -> repository.getHead(Runtime owner, policyId)
  -> require same exact ref/fingerprint and mode != off
  -> allow effect OR stop; already-dispatched effect only reconciles
~~~

唯一write owner是<code>MemoryRefinementPolicyRepositoryPort</code>的ITEM-34 adapter；同owner/policy ID只有一条policy revision chain；同owner/automatic trigger/targetScope只有一条TriggerPolicyBinding revision chain，两者共用owner-scoped command truth。Binding是routing row，不发policy/approval receipt，也不是第二policy entity。ITEM-06 generic Admin不拥有domain row。

## 4. 技术逻辑

### Durable closed records

~~~ts
interface MemoryRefinementPolicyRecordV1 {
  schema: "prologue.memory-refinement-policy.v1";
  ownerNamespaceDigest: Sha256Digest;
  policyId: string;
  revision: number;
  definition: MemoryRefinementPolicy;
  policyFingerprint: Sha256Digest;
}

interface MemoryRefinementTriggerPolicyBindingRecordV1 {
  schema: "prologue.memory-refinement-trigger-policy-binding.v1";
  ownerNamespaceDigest: Sha256Digest;
  trigger: MemoryRefinementAutomaticTrigger;
  targetScope: MemoryScope;
  binding: MemoryRefinementTriggerPolicyBinding;
}

~~~

Adapter不得创建 ITEM-34 PolicyCommand、TriggerBindingCommand、last-result map或domain multi-record transaction。每次policy或binding mutation只对该domain row做一次single CAS，并把ITEM-02 owner保留的idempotency/atomic receipt作为同一调用的preimage与结果truth；same key/fingerprint由ITEM-02 receipt byte-exact replay，different fingerprint冲突，CAS loser不写domain row。若ITEM-02当前seam不能把一条row CAS与retained idempotency receipt线性化，本WO保持blocked并由ITEM-02唯一owner作最小amendment，执行者不得补第二ledger。

### Command preimage

~~~text
SHA256("prologue-memory-refinement-policy-command-v1\0"
  || commandKind
  || owner canonical bytes
  || policyId
  || optional expectedRef
  || canonical next policy without ref/fingerprint
  || idempotencyKey)

SHA256("prologue-memory-refinement-trigger-policy-binding-command-v1\0"
  || commandKind
  || owner canonical bytes
  || trigger
  || targetScope canonical bytes
  || expectedBindingRevision
  || next state
  || optional next policy exact ref/fingerprint
  || idempotencyKey)
~~~

同key同fingerprint返回original exact policy/binding；同key异fingerprint为global idempotency conflict。Policy update与binding bind/unbind都先查ledger replay，再读exact current，再CAS；binding create只允许expectedRevision=0，后续必须exact current revision+1；revision drift返回global revision conflict与same-owner currentRevision。Unbound tombstone保留history且禁止policy fields；bound必须绑定same-owner exact policy ref/fingerprint。

### Resolve control order

Explicit：validate shape → derive owner → exact policy get → mode非off → trigger/scope/deadline allowlist → detached frozen policy。

Automatic：只允许在 ITEM-04 typed delivery claim 首次 <code>reserved</code> 后调用：validate owner-issued trigger input → derive owner → composite-key current binding get → absent/unbound返回none → validate bound closed fields/revision/fingerprint → exact policy get → same owner/ref/fingerprint/current head → mode非off且trigger/scope允许 → detached frozen binding+policy。Caller只能把<code>bindingRevision/bindingFingerprint + policy exact ref/fingerprint</code>的owner-neutral projection或none CAS绑定到ITEM-04 claim；不得序列化完整ITEM-34 binding row。Restart复用routing-bound truth，不能重新resolve latest。Signal/payload中的policy-like extra field在binding lookup前拒绝；禁止list policies/latest resolution或fallback到manual/default policy。本WO不创建delivery record/repository。

任何 fail 时 Operation/source/extractor call=0。

每个新 external Effect 都先调用 <code>assertCurrentForEffect</code>：source snapshot、bounded UTF-8 read、pending-resource stage、ProductFunction invocation、candidate prepare、Pending create、candidate eligibility inspection、source availability revalidation 与 Memory accept 均在闭集内。若 current head 已更新、删除或 <code>mode="off"</code>，返回 <code>MEMORY_REFINEMENT_POLICY_STALE</code> / <code>MEMORY_REFINEMENT_POLICY_DISABLED</code>，该 Effect call=0。已 dispatch Effect 只 inspect/reconcile；历史 PlanSpec/receipt 按 frozen revision 解释。Cleanup、Pending cancel 与已 dispatch reconcile 不是新业务 Effect，不能因 policy drift 被阻止。

### Crash/concurrency

- create/update response loss：同 key replay command truth；
- crash prepared before policy commit：adapter 按 ITEM-02 owner 冻结的 atomic semantics 完成或返回未提交，不能猜；
- 两 create 同 ID 不同 key：一个 revision1 成功，另一 resource conflict；
- 两 update 同 expectedRef：一个 revision+1 成功，loser revision conflict；
- update 与 resolve 竞争：resolve 只看到某个完整 revision，不见 half record；
- update/off 与 in-flight Operation 竞争：effect fence 的 <code>getHead</code> 只看到完整 head；same frozen ref/fingerprint 才允许新 Effect，drift/off 时 lower Effect call=0；历史 facts 不重写；
- bind/unbind response loss：同key/fingerprint replay original binding revision；不得写第二row；
- bind与unbind/两个bind同expected revision竞争：一个CAS winner，loser revision conflict；
- binding与signal resolve竞争：signal只观察完整旧或新revision；unbound/foreign/stale binding零Operation；policy update后旧binding不latest-follow，必须App显式rebind；
- storage unknown：原样 <code>STORAGE_UNAVAILABLE/CORRUPT</code>，不返回 synthetic policy。

## 5. Contract

Owner：<code>CTR-ITEM-34-002</code>，复用 <code>CTR-ITEM-34-001</code> codec。Mock：ITEM-02 Contract-compatible AtomicStore memory double + injected Runtime owner；consumer：WO-003 start、WO-007 trigger、WO-009 public。

Stable ITEM-34 errors：

- not found → <code>MEMORY_REFINEMENT_POLICY_NOT_FOUND</code>；
- mode=off / trigger 不允许 → <code>MEMORY_REFINEMENT_POLICY_DISABLED</code>；
- malformed → <code>MEMORY_REFINEMENT_INPUT_INVALID</code>。

Global revision/idempotency/storage/clock codes 原样；跨 owner exact get 与不存在返回同 safe not-found 且无 currentRevision。

Version：record/policy schema 1。改变 owner mapping、policy kind、fingerprint、single-row CAS/idempotency receipt relation、mode/trigger 词表为 breaking/security review；新增 optional trigger 在 owner matrix 允许后为 minor。

## 6. 行为与边界

### Closed fixture

<code>FX-ITEM-34-002</code> exact header：<code>schemaVersion,fixtureId,cases</code>；32 rows：

- 4 create/get/resolve happy cases；
- 3 update/revision cases；
- 3 idempotency replay/conflict/response-loss；
- 4 absent/off/trigger/scope default-off，并拒绝 hostile extra <code>enabled</code>；
- 2 owner isolation；
- 2 concurrent updates；
- 2 hostile record/corruption。
- 4 current-head update/off vs new-Effect fence races（历史 fact 保留、lower Effect=0、dispatch 后只 reconcile）。
- 8 TriggerPolicyBinding bind/unbind/get/resolve/idempotency/CAS/default-none/stale-policy/signal-policy-forgery cases。

Independent oracle 手写 command fingerprint、expected revision 与 exact repository trace；不 import production service/digest。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/application/policy-service.ts</code>
2. <code>packages/sdk/src/memory/refinement/ports/policy-repository.ts</code>
3. <code>packages/sdk/src/memory/refinement/adapters/storage-policy-repository.ts</code>
4. <code>packages/sdk/test/fixtures/item-34/policy-resolution-v1.json</code>
5. <code>packages/sdk/test/item-34/policy-service.test.ts</code>

### Denylist

其余全仓只读；禁止 WO-001 文件、ITEM-02/06/12/19、public、Operation、trigger、package/lock/node_modules、artifact/evidence。不得创建 generic Admin registration 或 hard-deny config。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/policy-service.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/domain-policy.test.ts","packages/sdk/test/item-02/atomic-store.contract.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/application/policy-service.ts","packages/sdk/src/memory/refinement/ports/policy-repository.ts","packages/sdk/src/memory/refinement/adapters/storage-policy-repository.ts","packages/sdk/test/item-34/policy-service.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
~~~

Ready 前必须将conditional imports替换为owner完成后的exact symbols，并逐条通过上述direct argv；不增加checksum、snapshot或独立manifest门。

DoD：

- 32 fixture rows + hostile descriptor mutations全pass；含4 current-head/update/off/effect-fence races与8 trigger-binding cases；
- delivery projection fixture证明only revision/fingerprint+policy exact ref/fingerprint，完整binding row/extra字段不得进入ITEM-04 claim；
- default-off cases exact 断言 Operation/source/extractor/candidate/Memory calls=0；
- CAS/idempotency/owner 隔离与 response-loss 覆盖；
- record/output closed/frozen/no-alias；
- static scan 无 second Admin kind、hard deny、Date/random/Map last-result；
- diff exact allowlist。

## 8. 失败与恢复

Contract/source drift → 停止且零写；ITEM-02不能提供single-row CAS+retained idempotency receipt → 回其owner amendment而非补偿ledger；corrupt row → storage corrupt原样；response loss只inspect/replay ITEM-02 owner receipt；任何已提交policy保留，测试失败不回滚用户其他revision。

## 9. 开工顺序

1. 签署 ITEM-19 policy owner mapping 与 ITEM-02 exact storage primitive。
2. WO-001 done；核对三类owner exact imports与source Contract。
3. 冻结五 target/preimage与direct argv，design→ready。
4. 前置 owner WOs done、direct commands 通过且无 allowlist 冲突，execution→ready。
5. 实现 Port→adapter→service→fixture/test，跑focused/upstream/TS direct gates。
6. Handoff WO-003/007：exact PolicyService/binding symbols、record schema、32 cases与direct command结果；无额外artifact/evidence。
